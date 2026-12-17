import { NextResponse } from "next/server";
import { getNdhProducts } from "@/lib/ndh";
import { cachedServerData, SERVER_CACHE } from "@/lib/serverDataCache";

export const dynamic = "force-dynamic";

const CACHE_CONTROL = "private, no-store, max-age=0, must-revalidate";

export async function GET() {
  try {
    const products = await cachedServerData(
      SERVER_CACHE.ndh,
      "active",
      () => getNdhProducts({ activeOnly: true }),
      5_000
    );

    const res = NextResponse.json({
      success: true,
      products,
    });
    res.headers.set("Cache-Control", CACHE_CONTROL);
    return res;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to load NDH items.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
