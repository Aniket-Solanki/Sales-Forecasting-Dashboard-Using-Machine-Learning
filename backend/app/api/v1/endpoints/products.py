from typing import Any, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import or_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.api.deps import get_current_user, get_db
from app.models.product import Product
from app.schemas.product import (
    ProductBulkResult,
    ProductCreate,
    ProductResponse,
    ProductUpdate,
)

router = APIRouter()


@router.get("/", response_model=List[ProductResponse])
async def read_products(
    db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(get_current_user),
    search: Optional[str] = None,
    category: Optional[str] = None,
    skip: int = 0,
    limit: int = 500,
) -> Any:
    """Retrieve list of products with optional search and category filters."""
    query = select(Product)
    if search:
        pattern = f"%{search.strip()}%"
        query = query.where(
            or_(
                Product.name.ilike(pattern),
                Product.sku.ilike(pattern),
                Product.category.ilike(pattern),
            )
        )
    if category:
        query = query.where(Product.category == category)

    query = query.order_by(Product.created_at.desc()).offset(skip).limit(limit)
    result = await db.execute(query)
    products = result.scalars().all()
    return products


@router.get("/{product_id}", response_model=ProductResponse)
async def read_product(
    product_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(get_current_user),
) -> Any:
    """Retrieve a single product by ID."""
    result = await db.execute(select(Product).where(Product.id == product_id))
    product = result.scalars().first()
    if not product:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found.",
        )
    return product


@router.post("/", response_model=ProductResponse, status_code=status.HTTP_201_CREATED)
async def create_product(
    product_in: ProductCreate,
    db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(get_current_user),
) -> Any:
    """Create a new product."""
    sku = product_in.sku.strip()
    name = product_in.name.strip()
    category = product_in.category.strip()

    if not sku or not name or not category:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="SKU, name, and category are required.",
        )

    result = await db.execute(select(Product).where(Product.sku == sku))
    product = result.scalars().first()
    if product:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A product with this SKU already exists.",
        )

    new_product = Product(sku=sku, name=name, category=category)
    db.add(new_product)
    await db.commit()
    await db.refresh(new_product)
    return new_product


@router.post("/bulk", response_model=ProductBulkResult, status_code=status.HTTP_201_CREATED)
async def bulk_create_products(
    items: List[ProductCreate],
    db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(get_current_user),
) -> Any:
    """Bulk import products, skipping duplicate SKUs."""
    existing_result = await db.execute(select(Product.sku))
    existing_skus = set(existing_result.scalars().all())

    created = 0
    skipped = 0
    errors: List[str] = []

    for idx, item in enumerate(items, start=1):
        sku = item.sku.strip()
        name = item.name.strip()
        category = item.category.strip()
        if not sku or not name or not category:
            errors.append(f"Row {idx}: SKU, name, and category are required.")
            skipped += 1
            continue
        if sku in existing_skus:
            skipped += 1
            continue
        db.add(Product(sku=sku, name=name, category=category))
        existing_skus.add(sku)
        created += 1

    if created > 0:
        await db.commit()

    return ProductBulkResult(created=created, skipped=skipped, errors=errors[:20])


@router.put("/{product_id}", response_model=ProductResponse)
async def update_product(
    product_id: UUID,
    product_in: ProductUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(get_current_user),
) -> Any:
    """Update an existing product's details."""
    result = await db.execute(select(Product).where(Product.id == product_id))
    product = result.scalars().first()
    if not product:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found.",
        )

    if product_in.sku is not None:
        new_sku = product_in.sku.strip()
        if not new_sku:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="SKU cannot be empty.",
            )
        if new_sku != product.sku:
            dup = await db.execute(select(Product).where(Product.sku == new_sku))
            if dup.scalars().first():
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Another product with this SKU already exists.",
                )
            product.sku = new_sku

    if product_in.name is not None:
        new_name = product_in.name.strip()
        if not new_name:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Product name cannot be empty.",
            )
        product.name = new_name

    if product_in.category is not None:
        new_cat = product_in.category.strip()
        if not new_cat:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Category cannot be empty.",
            )
        product.category = new_cat

    await db.commit()
    await db.refresh(product)
    return product


@router.delete("/{product_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_product(
    product_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(get_current_user),
) -> Response:
    """Delete a product along with its associated sales history and forecasts."""
    result = await db.execute(select(Product).where(Product.id == product_id))
    product = result.scalars().first()
    if not product:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found.",
        )

    await db.delete(product)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
