import { NextResponse } from "next/server";
import { loadRedisProducts, productRedisKey, saveRedisProduct } from "@/lib/productRedisStore";
import {
  parseCategoriesFromBody,
  expandCategoryTags,
  applyProductCategoryPatch,
  resolveCategoryPatchInput,
} from "@/lib/productCategories";
import {
  mainCategoryToNewItemStorageLabel,
  parseNewItemStorageLabel,
  resolveNewItemStorageLabel,
} from "@/lib/newItemStorageLabel";
import { mapLegacyCategoryToMain } from "@/lib/catalogMainCategories";
import { parseNewPublishedDate, parseNewItemComingDate } from "@/lib/catalogNewItems";
import { normalizeNewItemListPrice } from "@/lib/newItemListPrice";
import { parseBoxesPerCase, parseOrderUnitsMode } from "@/lib/orderUnit";
import { bustServerDataCache, SERVER_CACHE } from "@/lib/serverDataCache";
import { redis } from "@/lib/redis";
import catalogData from "@/data/catalog_sku_master_extracted.json";

export const dynamic = "force-dynamic";

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "536678";

type Product = {
  sku: string;
  name?: string;
  brand?: string;
  status?: string;
  size?: string;
  orderUnits?: string;
  boxesPerCase?: number;
  barcode?: string;
  upc?: string;
  limitedQty?: string;
  palletSize?: string;
  imageUrl?: string;
  category?: string;
  categories?: string[];
  isNew?: boolean;
  justAdded?: boolean;
  importedAt?: string;
  newSince?: string;
  newPublishedDate?: string;
  newItemComingDate?: string;
  newItemDescription?: string;
  newItemDescriptionPdfUrl?: string;
  newItemStorageLabel?: "DRY" | "FROZEN" | "FRESH";
  newItemListPrice?: string;
  newItemOutOfStock?: boolean;
  newItemComingSoon?: boolean;
  outOfStock?: boolean;
  source?: string;
  updatedAt?: string;
};

function checkAdmin(req: Request) {
  return (req.headers.get("x-admin-password") || "") === ADMIN_PASSWORD;
}

export async function GET(req: Request) {
  if (!checkAdmin(req)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const map = new Map<string, Product>();

    for (const item of catalogData as Product[]) {
      if (!item.sku) continue;

      const sku = String(item.sku).toUpperCase();

      map.set(sku, {
        ...item,
        sku,
        source: "Catalog",
      });
    }

    const redisProducts = await loadRedisProducts<Product>();

    for (const item of redisProducts) {
      if (!item?.sku) continue;

      const sku = String(item.sku).toUpperCase();

      map.set(sku, {
        ...(map.get(sku) || {}),
        ...item,
        sku,
        source: "Redis",
      });
    }

    return NextResponse.json({
      success: true,
      products: Array.from(map.values()).sort((a, b) =>
        a.sku.localeCompare(b.sku)
      ),
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Failed to load products." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  if (!checkAdmin(req)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const body = await req.json();

    const sku = String(body?.sku || "").trim().toUpperCase();
    const name = String(body?.name || "").trim();
    const brand = String(body?.brand || "").trim();
    const status = String(body?.status || "").trim().toUpperCase();
    const size = String(body?.size || "").trim();
    const orderUnits = parseOrderUnitsMode(body?.orderUnits) || undefined;
    const boxesPerCase =
      body?.boxesPerCase === undefined || body?.boxesPerCase === ""
        ? undefined
        : parseBoxesPerCase("", body.boxesPerCase) || undefined;
    const barcode = String(body?.barcode || "").trim();
    const upc = String(body?.upc || "").trim();
    const limitedQty = String(body?.limitedQty || "").trim();
    const palletSize = String(body?.palletSize || "").trim();
    const imageUrl = String(body?.imageUrl || "").trim();
    const categories = expandCategoryTags(parseCategoriesFromBody(body)).slice(0, 1);
    const isNew = Boolean(body?.isNew);
    const justAdded = Boolean(body?.justAdded);
    const newItemOutOfStock = Boolean(body?.newItemOutOfStock);
    const newItemComingSoon = Boolean(body?.newItemComingSoon);
    const outOfStock = Boolean(body?.outOfStock);
    const newItemDescription = String(body?.newItemDescription || "").trim();
    const newItemDescriptionPdfUrl = String(body?.newItemDescriptionPdfUrl || "").trim();
    const publishedInput =
      body?.newPublishedDate !== undefined
        ? String(body.newPublishedDate || "").trim()
        : "";
    const comingDateInput =
      body?.newItemComingDate !== undefined
        ? String(body.newItemComingDate || "").trim()
        : "";
    const listPriceInput =
      body?.newItemListPrice !== undefined ? String(body.newItemListPrice || "").trim() : "";

    if (!sku) {
      return NextResponse.json({ error: "Missing SKU." }, { status: 400 });
    }

    const existing: Product =
      (await redis.get<Product>(productRedisKey(sku))) ||
      ((catalogData as Product[]).find((item) => String(item.sku || "").toUpperCase() === sku) ?? { sku });

    const newItemStorageLabel =
      resolveNewItemStorageLabel({
        category: categories[0],
        categories,
        newItemStorageLabel: body?.newItemStorageLabel,
      }) ??
      mainCategoryToNewItemStorageLabel(mapLegacyCategoryToMain(existing.category || "")) ??
      parseNewItemStorageLabel(existing.newItemStorageLabel);

    const newPublishedDate =
      body?.newPublishedDate !== undefined
        ? publishedInput
          ? parseNewPublishedDate(publishedInput)
          : undefined
        : existing.newPublishedDate;

    const newItemComingDate =
      body?.newItemComingDate !== undefined
        ? comingDateInput
          ? parseNewItemComingDate(comingDateInput)
          : undefined
        : existing.newItemComingDate;

    const newItemListPrice =
      body?.newItemListPrice !== undefined
        ? normalizeNewItemListPrice(listPriceInput)
        : existing.newItemListPrice;

    if (publishedInput && !newPublishedDate) {
      return NextResponse.json(
        { error: "Invalid published date. Use YYYY-MM-DD." },
        { status: 400 }
      );
    }

    if (comingDateInput && !newItemComingDate) {
      return NextResponse.json(
        { error: "Invalid coming date. Use YYYY-MM-DD." },
        { status: 400 }
      );
    }

    const now = new Date().toISOString();
    const newSince = isNew ? existing.newSince || now : existing.newSince;

    const product: Product = {
      ...existing,
      sku,
      name,
      brand,
      status,
      size,
      orderUnits,
      boxesPerCase,
      barcode,
      upc,
      limitedQty,
      palletSize,
      imageUrl,
      categories: categories.length > 0 ? categories : undefined,
      category: categories.length > 0 ? categories[0] : undefined,
      isNew,
      justAdded,
      newItemOutOfStock: isNew ? newItemOutOfStock : false,
      newItemComingSoon: isNew ? newItemComingSoon : false,
      outOfStock,
      newSince,
      newPublishedDate,
      newItemComingDate: isNew ? newItemComingDate : undefined,
      newItemListPrice,
      newItemDescription: newItemDescription || undefined,
      newItemDescriptionPdfUrl: newItemDescriptionPdfUrl || undefined,
      newItemStorageLabel,
      source: "Redis",
      updatedAt: now,
    };

    await saveRedisProduct(product);

    bustServerDataCache(SERVER_CACHE.catalog);
    bustServerDataCache(SERVER_CACHE.showcase);

    return NextResponse.json({
      success: true,
      product,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Failed to save product." },
      { status: 500 }
    );
  }
}

/** Category-only update. Merges onto the existing Redis/catalog product so other fields stay intact. */
export async function PATCH(req: Request) {
  if (!checkAdmin(req)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const sku = String(body?.sku || "").trim().toUpperCase();

    if (!sku) {
      return NextResponse.json({ error: "Missing SKU." }, { status: 400 });
    }

    const hasCategory = Boolean(body && Object.prototype.hasOwnProperty.call(body, "category"));
    const hasBoxesPerCase = Boolean(body && Object.prototype.hasOwnProperty.call(body, "boxesPerCase"));
    if (!hasCategory && !hasBoxesPerCase) {
      return NextResponse.json({ error: "Missing category." }, { status: 400 });
    }

    if (hasCategory) {
      const categories = resolveCategoryPatchInput(body.category);
      if (categories === null) {
        return NextResponse.json(
          { error: "Invalid category. Use DRY, FROZEN, FRESH, HOUSEWARE, or empty for AUTO." },
          { status: 400 }
        );
      }
    }

    const boxesPerCase = hasBoxesPerCase
      ? body.boxesPerCase === "" || body.boxesPerCase == null
        ? undefined
        : parseBoxesPerCase("", body.boxesPerCase) || undefined
      : undefined;
    if (hasBoxesPerCase && body.boxesPerCase !== "" && body.boxesPerCase != null && !boxesPerCase) {
      return NextResponse.json({ error: "Boxes per case must be 2–200." }, { status: 400 });
    }

    const catalogProduct = (catalogData as Product[]).find(
      (item) => String(item.sku || "").toUpperCase() === sku
    );
    const redisProduct = await redis.get<Product>(productRedisKey(sku));
    if (!catalogProduct && !redisProduct) {
      return NextResponse.json({ error: "Product not found." }, { status: 404 });
    }

    const existing: Product = {
      ...(catalogProduct ?? { sku }),
      ...(redisProduct ?? {}),
      sku,
    };

    const withCategory = hasCategory ? applyProductCategoryPatch(existing, body.category) : existing;
    const newItemStorageLabel =
      resolveNewItemStorageLabel({
        category: withCategory.category,
        categories: withCategory.categories,
        newItemStorageLabel: existing.newItemStorageLabel,
      }) ?? parseNewItemStorageLabel(existing.newItemStorageLabel);

    const product: Product = {
      ...withCategory,
      sku,
      ...(hasBoxesPerCase ? { boxesPerCase } : {}),
      newItemStorageLabel,
      source: "Redis",
      updatedAt: new Date().toISOString(),
    };

    await saveRedisProduct(product);

    bustServerDataCache(SERVER_CACHE.catalog);
    bustServerDataCache(SERVER_CACHE.showcase);

    return NextResponse.json({
      success: true,
      product,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Failed to update category." },
      { status: 500 }
    );
  }
}