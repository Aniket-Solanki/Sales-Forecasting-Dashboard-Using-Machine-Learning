from datetime import date
from typing import Any, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import and_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.api.deps import get_current_user, get_db
from app.models.product import Product
from app.models.sales_history import SalesHistory
from app.schemas.sales import (
    SalesBulkResult,
    SalesHistoryCreate,
    SalesHistoryResponse,
    SalesHistoryUpdate,
)

router = APIRouter()


@router.get("/", response_model=List[SalesHistoryResponse])
async def read_sales_history(
    db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(get_current_user),
    product_id: Optional[UUID] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    skip: int = 0,
    limit: int = 500,
) -> Any:
    """Retrieve historical sales records, with optional filtering by product and date range."""
    query = select(SalesHistory)
    filters = []

    if product_id:
        filters.append(SalesHistory.product_id == product_id)
    if start_date:
        filters.append(SalesHistory.date >= start_date)
    if end_date:
        filters.append(SalesHistory.date <= end_date)

    if filters:
        query = query.where(and_(*filters))

    query = query.order_by(SalesHistory.date.desc()).offset(skip).limit(limit)
    result = await db.execute(query)
    sales = result.scalars().all()
    return sales


@router.post("/", response_model=SalesHistoryResponse, status_code=status.HTTP_201_CREATED)
async def create_sales_history(
    sales_in: SalesHistoryCreate,
    db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(get_current_user),
) -> Any:
    """Ingest a new historical sales record."""
    product_result = await db.execute(
        select(Product).where(Product.id == sales_in.product_id)
    )
    product = product_result.scalars().first()
    if not product:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="The referenced product ID does not exist.",
        )

    duplicate_result = await db.execute(
        select(SalesHistory).where(
            and_(
                SalesHistory.product_id == sales_in.product_id,
                SalesHistory.date == sales_in.date,
            )
        )
    )
    duplicate = duplicate_result.scalars().first()
    if duplicate:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A sales record already exists for this product on the specified date.",
        )

    new_sales = SalesHistory(
        product_id=sales_in.product_id,
        date=sales_in.date,
        units_sold=sales_in.units_sold,
        revenue=sales_in.revenue,
    )
    db.add(new_sales)
    await db.commit()
    await db.refresh(new_sales)
    return new_sales


@router.post("/bulk", response_model=SalesBulkResult, status_code=status.HTTP_201_CREATED)
async def bulk_create_sales_history(
    items: List[SalesHistoryCreate],
    upsert: bool = Query(True, description="Update existing records matching product_id and date"),
    db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(get_current_user),
) -> Any:
    """Bulk import historical sales records."""
    product_result = await db.execute(select(Product.id))
    valid_product_ids = set(product_result.scalars().all())

    existing_result = await db.execute(select(SalesHistory))
    existing_map = {
        (row.product_id, row.date): row for row in existing_result.scalars().all()
    }

    created = 0
    updated = 0
    skipped = 0
    errors: List[str] = []

    for idx, item in enumerate(items, start=1):
        if item.product_id not in valid_product_ids:
            errors.append(f"Row {idx}: Product ID {item.product_id} not found.")
            skipped += 1
            continue

        key = (item.product_id, item.date)
        if key in existing_map:
            if upsert:
                existing_row = existing_map[key]
                existing_row.units_sold = item.units_sold
                existing_row.revenue = item.revenue
                updated += 1
            else:
                skipped += 1
        else:
            new_row = SalesHistory(
                product_id=item.product_id,
                date=item.date,
                units_sold=item.units_sold,
                revenue=item.revenue,
            )
            db.add(new_row)
            existing_map[key] = new_row
            created += 1

    if created > 0 or updated > 0:
        await db.commit()

    return SalesBulkResult(
        created=created, updated=updated, skipped=skipped, errors=errors[:20]
    )


@router.put("/{sales_id}", response_model=SalesHistoryResponse)
async def update_sales_history(
    sales_id: int,
    sales_in: SalesHistoryUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(get_current_user),
) -> Any:
    """Update an existing historical sales record."""
    result = await db.execute(select(SalesHistory).where(SalesHistory.id == sales_id))
    record = result.scalars().first()
    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Sales record not found.",
        )

    new_product_id = sales_in.product_id if sales_in.product_id is not None else record.product_id
    new_date = sales_in.date if sales_in.date is not None else record.date

    if sales_in.product_id is not None and sales_in.product_id != record.product_id:
        prod_check = await db.execute(
            select(Product).where(Product.id == sales_in.product_id)
        )
        if not prod_check.scalars().first():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="The referenced product ID does not exist.",
            )

    if new_product_id != record.product_id or new_date != record.date:
        dup_check = await db.execute(
            select(SalesHistory).where(
                and_(
                    SalesHistory.product_id == new_product_id,
                    SalesHistory.date == new_date,
                    SalesHistory.id != sales_id,
                )
            )
        )
        if dup_check.scalars().first():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="A sales record already exists for this product on the specified date.",
            )

    record.product_id = new_product_id
    record.date = new_date
    if sales_in.units_sold is not None:
        record.units_sold = sales_in.units_sold
    if sales_in.revenue is not None:
        record.revenue = sales_in.revenue

    await db.commit()
    await db.refresh(record)
    return record


@router.delete("/{sales_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_sales_history(
    sales_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(get_current_user),
) -> Response:
    """Delete a historical sales record."""
    result = await db.execute(select(SalesHistory).where(SalesHistory.id == sales_id))
    record = result.scalars().first()
    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Sales record not found.",
        )

    await db.delete(record)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
