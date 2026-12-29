"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { brandMatchesFilter, isKnownBrandFilter, splitBrandFilters } from "@/lib/catalogBrands";
import { productMatchesCategoryFilters } from "@/lib/productCategories";
import { CATEGORY_OPTIONS } from "@/lib/inferCategory";

import { CatalogVirtualGrid } from "./components/CatalogVirtualGrid";
import { CatalogQtyCard } from "./components/CatalogQtyCard";
import { OrderAdminBar } from "./components/OrderAdminBar";
import { OrderCartModal } from "./components/OrderCartModal";
import { OrderBarcodeScanner } from "./components/OrderBarcodeScanner";
import { OrderFloatingCartFab } from "./components/OrderFloatingCartFab";
import { OrderPastOrdersModal } from "./components/OrderPastOrdersModal";
import { OrderQuickOrderPanel } from "./components/OrderQuickOrderPanel";
import { OrderQuickPicksStrip } from "./components/OrderQuickPicksStrip";
import { SkuOrderHistoryModal } from "./components/SkuOrderHistoryModal";
import { OrderInput } from "./components/OrderInput";
import { OrderNoticePopup } from "./components/OrderNoticePopup";
import { OrderReviewModal } from "./components/OrderReviewModal";
import { OrderSubmittedModal } from "./components/OrderSubmittedModal";
import { ProductImage } from "./components/ProductImage";
import { replaceCatalog, catalog, patchCatalogItem, patchSkuFields } from "./catalogState";
import { ADMIN_UNLOCK_TAP_COUNT, ADMIN_UNLOCK_TAP_WINDOW_MS, isAdminUnlockSearch } from "./adminUnlock";
import { isProductOrderingBlocked } from "@/lib/productAvailability";
import { inventoryCueKind } from "@/lib/inventoryCue";
import { sanitizeQtyInput } from "@/lib/qtyInput";
import { compareCatalogByNewestImport, compareCatalogForDisplay, formatNewItemComingDate } from "@/lib/catalogNewItems";
import { isSeasonalEtaPending } from "@/lib/seasonalItems";
import { clearCustomerSession, readCustomerSession, updateCustomerOrderEmail } from "@/lib/customerSession";
import {
  hasSavedAdminPassword,
  getSavedAdminPassword,
  persistAdminPassword,
  clearSavedAdminPassword,
  verifyAdminPassword,
} from "@/app/admin/_components/useAdminAuth";
import {
  formatBrandLabel,
  formatClearanceDetails,
  formatPromoBuyXGetY,
  formatPromoBuyXGetYPackHint,
  formatPromoDetails,
  getPromoBogoPackSize,
  formatPromotionDealReviewLabel,
  getPromotionDealHighlight,
  generateOrderRef,
  getCatalogItemBySku,
  withCatalogCardFields,
  getDisplayStatus,
  getStatusBadgeStyle,
  formatOrderNotAvailableMessage,
  getUnavailableSubmitLines,
  findCatalogItemByScanCode,
  catalogSearchQueryFromScan,
  isOrderSearchQtyAdjustKey,
  resolveCatalogFilterTargetItem,
  resolveListSearchTargetItem,
  filterItemsBySearchQuery,
  resolveQuickSearchTargetItem,
  isNewItem,
  isOrderableItem,
  isReadyToOrderItem,
  isCustomerVisibleCatalogItem,
  scoreCatalogSearchQuery,
} from "./catalogUtils";
import { DEFAULT_ORDER_EMAIL, isValidOrderEmail, resolveCustomerOrderEmail } from "@/lib/customerOrderEmail";
import {
  formatCustomerInvoicePriceLabel,
  type CustomerInvoicePriceEntry,
} from "@/lib/customerInvoicePriceDisplay";
import {
  buildCatalogQtyMapFromDraft,
  cartItemsFromQtyMap,
  cloudDraftsEquivalent,
  countDraftItems,
  deviceQtyForSharedTotal,
  draftSaveFingerprint,
  ensureDeviceCarts,
  getOrCreateOrderDeviceId,
  markSkuReaddedInDraft,
  markSkuRemovedInDraft,
  mergeOrderDrafts,
  normalizeOrderDraft,
  type OrderDraftPayload,
} from "@/lib/orderDraft";
import {
  loadFavoriteSkusPayload,
  mergeFavoriteSkusPayloads,
  normalizeFavoriteSku,
  saveFavoriteSkusPayload,
  toggleFavoriteSku,
  type FavoriteSkusPayload,
} from "@/lib/favoriteSkus";
import { buildSkuOrderHistoryIndex, getLatestSkuOrderHistoryEntry } from "@/lib/skuOrderHistory";
import {
  applyQtyDelta,
  applyQtySet,
  buildCartDisplayItems,
  countCartLines,
  countTotalCases,
  expandOrderSubmitLines,
  cartLineKind,
  cartLinePoolKey,
  getCatalogQty,
  getClearanceQty,
  getNdhQty,
  ndhSkuSet,
  nhItemsSkuSet,
  type QtyMaps,
  type QtySource,
} from "@/lib/orderNhItems";
import { ndhListingKey } from "@/lib/ndhListParse";
import { attachNdhPrices, buildOrderDownloadCsv } from "@/lib/orderSubmitEmail";
import { estimateOrderPallets } from "@/lib/orderPallet";
import {
  attachSellUnits,
  dualInnerSellUnit,
  isPackChoiceMode,
  isSellUnit,
  parseBoxesPerCase,
  resolveOrderUnitsMode,
  resolveSellUnit,
  type SellUnit,
} from "@/lib/orderUnit";
import { copy } from "./orderCopy";
import { readInitialStickyPanelOpen, useMobileViewport } from "./useMobileViewport";
import {
  brandSelectStyle,
  cardStyle,
  categoryBarStyle,
  categoryButtonStyle,
  emptyStyle,
  filterBlockStyle,
  filterLabelStyle,
  limitedBadgeStyle,
  modeButtonStyle,
  promoModeButtonStyle,
  ndhModeButtonStyle,
  newItemsModeButtonStyle,
  seasonalModeButtonStyle,
  primarySmallButtonStyle,
  secondaryButtonStyle,
  smallButtonStyle,
  submitButtonStyle,
} from "./orderStyles";
import type {
  CartItem,
  CatalogItem,
  ClearanceItem,
  Lang,
  OrderHistoryItem,
  OrderMode,
  PromotionItem,
} from "./types";

/** Temporary: hide Quick order tab until we re-enable it. */
const QUICK_ORDER_ENABLED = false;
/** Temporary: hide Seasonal tab until we re-enable it. */
const SEASONAL_TAB_ENABLED = false;

const ORDER_LANG_LABELS: Record<Lang, string> = {
  en: "EN",
  zh: "中文",
  ko: "한국어",
  vi: "Tiếng Việt",
};


const categoryOptions = CATEGORY_OPTIONS;

function saleMapsFromCart(prev: CartItem[]) {
  const clearance: Record<string, string> = {};
  const ndh: Record<string, string> = {};
  for (const item of prev) {
    const sku = item.sku.toUpperCase();
    if (item.ndh) ndh[ndhListingKey(sku, item.expiryDate)] = item.qty;
    else if (item.nhItems) clearance[sku] = item.qty;
  }
  return { clearance, ndh };
}

function cartRowsEqual(prev: CartItem[], next: CartItem[]) {
  return (
    prev.length === next.length &&
    next.every((item, index) => {
      const old = prev[index];
      return (
        Boolean(old) &&
        old.sku === item.sku &&
        old.qty === item.qty &&
        Boolean(old.nhItems) === Boolean(item.nhItems) &&
        Boolean(old.ndh) === Boolean(item.ndh) &&
        String(old.expiryDate || "") === String(item.expiryDate || "")
      );
    })
  );
}

export default function OrderPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const skuInputRef = useRef<HTMLInputElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const submitLockRef = useRef(false);
  const autoLoadedRef = useRef(false);
  const clearanceFetchedRef = useRef(false);
  const ndhFetchedRef = useRef(false);
  const transientMsgTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const addSkuToCartRef = useRef<(sku: string, qty?: string) => void>(() => {});
  const qtyInputRef = useRef("");
  const draftSnapshotRef = useRef({
    accountNo: "",
    storeName: "",
    phone: "",
    orderEmail: DEFAULT_ORDER_EMAIL,
    note: "",
    cart: [] as CartItem[],
    catalogQtyMap: {} as Record<string, string>,
    catalogUnitMap: {} as Record<string, string>,
  });
  const deviceIdRef = useRef("");
  const cloudDraftRef = useRef<OrderDraftPayload | null>(null);
  const deviceQtyMapRef = useRef<Record<string, string>>({});
  const cartDirtyRef = useRef(false);
  const lastLocalEditAtRef = useRef(0);
  const lastCloudUpdatedAtRef = useRef("");
  const lastSavedDraftFingerprintRef = useRef("");
  const lastPostedPhoneRef = useRef<string | null>(null);
  const favoriteUpdatedAtRef = useRef(0);
  const favoriteDirtyRef = useRef(false);
  const adminUnlockTapsRef = useRef(0);
  const adminUnlockTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [lang, setLang] = useState<Lang>("en");
  const [mode, setMode] = useState<OrderMode>("catalog");
  const [ready, setReady] = useState(false);
  const [accountNo, setAccountNo] = useState("");
  const [storeName, setStoreName] = useState("");
  const [phone, setPhone] = useState("");
  const [orderEmail, setOrderEmail] = useState(DEFAULT_ORDER_EMAIL);
  const [note, setNote] = useState("");
  const [skuInput, setSkuInput] = useState("");
  const [qtyInput, setQtyInput] = useState("");
  qtyInputRef.current = qtyInput;
  const [cart, setCart] = useState<CartItem[]>([]);
  const [catalogQtyMap, setCatalogQtyMap] = useState<Record<string, string>>({});
  const [catalogUnitMap, setCatalogUnitMap] = useState<Record<string, string>>({});
  /** Session-only clearance cart — independent from catalogQtyMap. Not saved in drafts. */
  const [clearanceQtyMap, setClearanceQtyMap] = useState<Record<string, string>>({});
  /** Session-only NDH cart — independent from catalog and Near Date Sale. Not saved in drafts. */
  const [ndhQtyMap, setNdhQtyMap] = useState<Record<string, string>>({});
  const [catalogSearch, setCatalogSearch] = useState("");
  const [categoryFilters, setCategoryFilters] = useState<string[]>([]);
  const [brandFilter, setBrandFilter] = useState("ALL");
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState("");
  const [toastMsg, setToastMsg] = useState("");
  const [showReview, setShowReview] = useState(false);
  const [lastSubmittedRef, setLastSubmittedRef] = useState("");
  const [lastSubmittedItems, setLastSubmittedItems] = useState<CartItem[]>([]);
  const [selectedItem, setSelectedItem] = useState<CatalogItem | null>(null);
  const [autoLoaded, setAutoLoaded] = useState(false);
  const [showAvailableOnly, setShowAvailableOnly] = useState(false);
  const [catalogShowFavoritesOnly, setCatalogShowFavoritesOnly] = useState(false);
  const [favoriteSkus, setFavoriteSkus] = useState<string[]>([]);
  const [showUpc, setShowUpc] = useState(false);
  const [showCustomerInfo, setShowCustomerInfo] = useState(false);
  const [invoicePricingEnabled, setInvoicePricingEnabled] = useState(false);
  const [invoicePriceEntries, setInvoicePriceEntries] = useState<
    Record<string, CustomerInvoicePriceEntry>
  >({});
  const [fullscreen, setFullscreen] = useState(false);
  const [showPastOrders, setShowPastOrders] = useState(false);
  const [skuHistorySku, setSkuHistorySku] = useState("");
  const [showCart, setShowCart] = useState(false);
  const [clearOrderArmed, setClearOrderArmed] = useState(false);
  const [catalogShowSelectedOnly, setCatalogShowSelectedOnly] = useState(false);
  const [catalogShowRecommendedOnly, setCatalogShowRecommendedOnly] = useState(false);
  const [catalogFiltersOpen, setCatalogFiltersOpen] = useState(false);
  const [barcodeScannerOpen, setBarcodeScannerOpen] = useState(false);
  const [recentItems, setRecentItems] = useState<CartItem[]>([]);
  const [orderHistory, setOrderHistory] = useState<OrderHistoryItem[]>([]);
  const skuOrderHistoryIndex = useMemo(
    () => buildSkuOrderHistoryIndex(orderHistory),
    [orderHistory]
  );
  const [catalogVersion, setCatalogVersion] = useState(0);
  const [promotionItems, setPromotionItems] = useState<PromotionItem[]>([]);
  const [promotionsLoading, setPromotionsLoading] = useState(false);
  const [seasonalItems, setSeasonalItems] = useState<CatalogItem[]>([]);
  const [seasonalLoading, setSeasonalLoading] = useState(false);
  const [clearanceItems, setClearanceItems] = useState<ClearanceItem[]>([]);
  const [clearanceLoading, setClearanceLoading] = useState(false);
  const [ndhItems, setNdhItems] = useState<ClearanceItem[]>([]);
  const [ndhLoading, setNdhLoading] = useState(false);
  const [showAdminEditLinks, setShowAdminEditLinks] = useState(false);
  const [adminUnlockOpen, setAdminUnlockOpen] = useState(false);
  const [adminPasswordInput, setAdminPasswordInput] = useState("");
  const [adminRemember, setAdminRemember] = useState(true);
  const [adminLoginError, setAdminLoginError] = useState("");
  const [adminLoginLoading, setAdminLoginLoading] = useState(false);
  const [stickyPanelOpen, setStickyPanelOpen] = useState(readInitialStickyPanelOpen);
  const isMobileViewport = useMobileViewport();

  useEffect(() => {
    if (!showCart) setClearOrderArmed(false);
  }, [showCart]);

  useEffect(() => {
    if (!accountNo) {
      setFavoriteSkus([]);
      setCatalogShowFavoritesOnly(false);
      favoriteUpdatedAtRef.current = 0;
      favoriteDirtyRef.current = false;
      return;
    }

    let cancelled = false;

    const syncFavorites = async () => {
      const local = loadFavoriteSkusPayload(accountNo);
      // Show local immediately so stars paint before the network round-trip.
      if (local && !cancelled) {
        setFavoriteSkus(local.skus);
        favoriteUpdatedAtRef.current = local.updatedAt;
      }

      let cloud: FavoriteSkusPayload | null = null;
      try {
        const res = await fetch(
          `/api/favorite-skus?accountNo=${encodeURIComponent(accountNo)}`,
          { method: "GET", cache: "no-store" }
        );
        const data = await res.json();
        if (res.ok && data?.favorites) {
          cloud = data.favorites as FavoriteSkusPayload;
        }
      } catch {
        /* offline — keep local */
      }
      if (cancelled) return;

      const merged = mergeFavoriteSkusPayloads(local, cloud);
      if (!merged) return;

      setFavoriteSkus(merged.skus);
      favoriteUpdatedAtRef.current = merged.updatedAt;
      saveFavoriteSkusPayload(accountNo, merged);

      // Push union / local migration so tablet/desktop share the same list.
      const sameSkuSet =
        Boolean(cloud) &&
        cloud!.skus.length === merged.skus.length &&
        merged.skus.every((sku) => cloud!.skus.includes(sku));
      const needsUpload =
        !cloud || cloud.updatedAt !== merged.updatedAt || !sameSkuSet;
      if (needsUpload) {
        try {
          const res = await fetch("/api/favorite-skus", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              accountNo,
              skus: merged.skus,
              updatedAt: merged.updatedAt || Date.now(),
            }),
          });
          const data = await res.json();
          if (res.ok && data?.favorites && !cancelled) {
            const saved = data.favorites as FavoriteSkusPayload;
            setFavoriteSkus(saved.skus);
            favoriteUpdatedAtRef.current = saved.updatedAt;
            saveFavoriteSkusPayload(accountNo, saved);
          }
        } catch {
          /* ignore */
        }
      }
    };

    void syncFavorites();
    return () => {
      cancelled = true;
    };
  }, [accountNo]);

  useEffect(() => {
    try {
      setShowUpc(localStorage.getItem("order_show_upc") === "1");
    } catch {
      setShowUpc(false);
    }
  }, []);

  const toggleShowUpc = useCallback(() => {
    setShowUpc((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("order_show_upc", next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const favoriteSkuSet = useMemo(
    () => new Set(favoriteSkus.map((sku) => normalizeFavoriteSku(sku))),
    [favoriteSkus]
  );

  const openSkuHistory = useCallback((sku: string) => {
    const clean = normalizeFavoriteSku(sku);
    if (clean) setSkuHistorySku(clean);
  }, []);

  const toggleCategoryFilter = (cat: string) => {
    if (cat === "ALL") {
      setCategoryFilters([]);
    } else {
      // Single-select: picking one category clears any other.
      setCategoryFilters((prev) => (prev.length === 1 && prev[0] === cat ? [] : [cat]));
    }
    if (isMobileViewport) setCatalogFiltersOpen(false);
  };

  const clearCatalogFilters = () => {
    setCategoryFilters([]);
    setBrandFilter("ALL");
    setCatalogShowRecommendedOnly(false);
    setCatalogShowFavoritesOnly(false);
    setCatalogShowSelectedOnly(false);
    setShowAvailableOnly(false);
    setCatalogSearch("");
    setCatalogFiltersOpen(false);
  };

  const categoryAllActive = categoryFilters.length === 0;

  const t = copy[lang];

  const passesAvailableFilter = useCallback(
    (item?: CatalogItem | null) =>
      Boolean(item) &&
      isOrderableItem(item) &&
      !isProductOrderingBlocked(item) &&
      inventoryCueKind(item?.inventory) !== "maybe_oos",
    []
  );

  const showTransientToast = useCallback((message: string, ms = 4000) => {
    if (transientMsgTimerRef.current) clearTimeout(transientMsgTimerRef.current);
    setToastMsg(message);
    transientMsgTimerRef.current = setTimeout(() => {
      setToastMsg((current) => (current === message ? "" : current));
      transientMsgTimerRef.current = null;
    }, ms);
  }, []);

  const loginAdminOnOrder = useCallback(async () => {
    if (adminLoginLoading) return;
    setAdminLoginLoading(true);
    setAdminLoginError("");
    const result = await verifyAdminPassword(adminPasswordInput);
    if (!result.ok) {
      setAdminLoginError(result.error);
      setAdminLoginLoading(false);
      return;
    }
    persistAdminPassword(adminPasswordInput, adminRemember);
    setShowAdminEditLinks(true);
    setAdminUnlockOpen(false);
    setAdminPasswordInput("");
    setAdminLoginLoading(false);
  }, [adminLoginLoading, adminPasswordInput, adminRemember]);

  const logoutAdminOnOrder = useCallback(() => {
    clearSavedAdminPassword();
    setShowAdminEditLinks(false);
    setAdminUnlockOpen(false);
    setAdminPasswordInput("");
    setAdminLoginError("");
  }, []);

  const tapAdminUnlock = useCallback(() => {
    if (showAdminEditLinks || adminUnlockOpen) return;
    adminUnlockTapsRef.current += 1;
    if (adminUnlockTapTimerRef.current) clearTimeout(adminUnlockTapTimerRef.current);
    if (adminUnlockTapsRef.current >= ADMIN_UNLOCK_TAP_COUNT) {
      adminUnlockTapsRef.current = 0;
      setAdminUnlockOpen(true);
      return;
    }
    adminUnlockTapTimerRef.current = setTimeout(() => {
      adminUnlockTapsRef.current = 0;
      adminUnlockTapTimerRef.current = null;
    }, ADMIN_UNLOCK_TAP_WINDOW_MS);
  }, [showAdminEditLinks, adminUnlockOpen]);

  const handleAdminCategoryChange = useCallback(
    async (sku: string, category: string) => {
      const password = getSavedAdminPassword();
      if (!password) {
        setShowAdminEditLinks(false);
        throw new Error("Admin login required.");
      }

      const res = await fetch("/api/admin/products", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-admin-password": password,
        },
        body: JSON.stringify({ sku, category }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showTransientToast(String(data?.error || t.adminCategoryFailed));
        throw new Error(String(data?.error || t.adminCategoryFailed));
      }

      const product = data?.product as
        | {
            category?: string;
            categories?: string[];
            newItemStorageLabel?: CatalogItem["newItemStorageLabel"];
          }
        | undefined;
      const patch = {
        category: product?.category ?? "",
        categories: Array.isArray(product?.categories) ? product.categories : category ? [category] : [],
        ...(product?.newItemStorageLabel ? { newItemStorageLabel: product.newItemStorageLabel } : {}),
      };
      patchCatalogItem(sku, patch);
      setSeasonalItems((prev) => patchSkuFields(prev, sku, patch));
      setPromotionItems((prev) => patchSkuFields(prev, sku, patch));
      setClearanceItems((prev) => patchSkuFields(prev, sku, patch));
      setCatalogVersion((v) => v + 1);
      showTransientToast(t.adminCategorySaved, 1800);
    },
    [showTransientToast, t.adminCategoryFailed, t.adminCategorySaved]
  );

  const handleAdminBoxesPerCaseChange = useCallback(
    async (sku: string, boxesPerCase: string) => {
      const password = getSavedAdminPassword();
      if (!password) {
        setShowAdminEditLinks(false);
        throw new Error("Admin login required.");
      }

      const res = await fetch("/api/admin/products", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-admin-password": password,
        },
        body: JSON.stringify({ sku, boxesPerCase }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showTransientToast(String(data?.error || t.boxesPerCaseFailed));
        throw new Error(String(data?.error || t.boxesPerCaseFailed));
      }

      const saved = Number(data?.product?.boxesPerCase);
      const patch = {
        boxesPerCase: Number.isInteger(saved) && saved >= 2 ? saved : undefined,
      };
      patchCatalogItem(sku, patch);
      setSeasonalItems((prev) => patchSkuFields(prev, sku, patch));
      setPromotionItems((prev) => patchSkuFields(prev, sku, patch));
      setClearanceItems((prev) => patchSkuFields(prev, sku, patch));
      setCatalogVersion((v) => v + 1);
      showTransientToast(t.boxesPerCaseSaved, 1800);
    },
    [showTransientToast, t.boxesPerCaseFailed, t.boxesPerCaseSaved]
  );

  const toggleFavorite = useCallback(
    (sku: string) => {
      const clean = normalizeFavoriteSku(sku);
      const wasFavorite = favoriteSkuSet.has(clean);
      const updatedAt = Date.now();
      favoriteDirtyRef.current = true;
      favoriteUpdatedAtRef.current = updatedAt;
      setFavoriteSkus((prev) => {
        const next = toggleFavoriteSku(prev, sku);
        if (accountNo) {
          saveFavoriteSkusPayload(accountNo, { accountNo, skus: next, updatedAt });
          void fetch("/api/favorite-skus", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ accountNo, skus: next, updatedAt }),
          })
            .then(async (res) => {
              const data = await res.json().catch(() => null);
              if (!res.ok || !data?.favorites) return;
              const saved = data.favorites as FavoriteSkusPayload;
              // Ignore stale responses after a newer local toggle.
              if (saved.updatedAt < favoriteUpdatedAtRef.current) return;
              favoriteUpdatedAtRef.current = saved.updatedAt;
              favoriteDirtyRef.current = false;
              setFavoriteSkus(saved.skus);
              saveFavoriteSkusPayload(accountNo, saved);
            })
            .catch(() => {
              /* local cache still has the toggle */
            });
        } else {
          favoriteDirtyRef.current = false;
        }
        return next;
      });
      showTransientToast(
        (wasFavorite ? t.favoriteRemoved : t.favoriteAdded).replace("{sku}", clean),
        2200
      );
    },
    [accountNo, favoriteSkuSet, showTransientToast, t.favoriteAdded, t.favoriteRemoved]
  );

  const dismissFloatingNotice = useCallback(() => {
    if (transientMsgTimerRef.current) {
      clearTimeout(transientMsgTimerRef.current);
      transientMsgTimerRef.current = null;
    }
    setToastMsg("");
    setSubmitMsg("");
  }, []);

  useEffect(() => {
    return () => {
      if (transientMsgTimerRef.current) clearTimeout(transientMsgTimerRef.current);
    };
  }, []);

  const invoicePriceLabelForSku = useCallback(
    (sku: string) =>
      invoicePricingEnabled
        ? formatCustomerInvoicePriceLabel(sku, invoicePriceEntries, t.invoicePrice)
        : undefined,
    [invoicePricingEnabled, invoicePriceEntries, t.invoicePrice]
  );

  useEffect(() => {
    const syncAdminEdit = () => {
      setShowAdminEditLinks(hasSavedAdminPassword());
    };
    syncAdminEdit();
    if (isAdminUnlockSearch(window.location.search)) {
      setAdminUnlockOpen(true);
    }

    const onVisible = () => {
      if (document.visibilityState === "visible") syncAdminEdit();
    };
    window.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", syncAdminEdit);

    const loadCatalog = async () => {
      try {
        const res = await fetch("/api/catalog");
        const data = await res.json();
        if (res.ok && Array.isArray(data.products)) {
          replaceCatalog(data.products);
          setCatalogVersion((v) => v + 1);
        }
      } catch {}
    };
    loadCatalog();
    return () => {
      window.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", syncAdminEdit);
    };
  }, []);

  useEffect(() => {
    if (!ready) return;

    const loadPromotions = async () => {
      setPromotionsLoading(true);
      try {
        const res = await fetch("/api/promotions");
        const data = await res.json();
        if (res.ok && Array.isArray(data.products)) {
          setPromotionItems(data.products);
        }
      } catch {
      } finally {
        setPromotionsLoading(false);
      }
    };

    void loadPromotions();
  }, [ready]);

  useEffect(() => {
    if (!ready || !SEASONAL_TAB_ENABLED) return;

    const loadSeasonal = async () => {
      setSeasonalLoading(true);
      try {
        const res = await fetch("/api/seasonal", { cache: "no-store" });
        const data = await res.json();
        if (res.ok && Array.isArray(data.products)) {
          setSeasonalItems(data.products);
        }
      } catch {
        /* ignore */
      } finally {
        setSeasonalLoading(false);
      }
    };

    void loadSeasonal();
  }, [ready]);

  useEffect(() => {
    if (!ready || mode !== "clearance" || clearanceFetchedRef.current) return;

    const loadClearance = async () => {
      clearanceFetchedRef.current = true;
      setClearanceLoading(true);
      try {
        const res = await fetch("/api/clearance");
        const data = await res.json();
        if (res.ok && Array.isArray(data.products)) {
          setClearanceItems(data.products);
        }
      } catch {
        clearanceFetchedRef.current = false;
      } finally {
        setClearanceLoading(false);
      }
    };

    void loadClearance();
  }, [ready, mode]);

  useEffect(() => {
    if (!ready || mode !== "ndh") return;

    const loadNdh = async () => {
      ndhFetchedRef.current = true;
      setNdhLoading(true);
      try {
        const res = await fetch("/api/ndh", { cache: "no-store" });
        const data = await res.json();
        if (res.ok && Array.isArray(data.products)) {
          setNdhItems(data.products);
        }
      } catch {
        ndhFetchedRef.current = false;
      } finally {
        setNdhLoading(false);
      }
    };

    void loadNdh();
  }, [ready, mode]);

  useEffect(() => {
    const saved = localStorage.getItem("lang") as Lang | null;
    if (saved === "en" || saved === "zh" || saved === "ko" || saved === "vi") setLang(saved);

    const savedMode = localStorage.getItem("order_mode");
    const savedDeals = localStorage.getItem("order_deals_sub");
    const savedPicks = localStorage.getItem("order_picks_sub");

    // Migrate legacy modes into Catalog / Promotions / NDH / New items.
    if (savedMode === "seasonal" && !SEASONAL_TAB_ENABLED) {
      setMode("catalog");
    } else if (savedMode === "clearance" || savedMode === "ndh") {
      setMode("ndh");
    } else if (
      savedMode === "catalog" ||
      savedMode === "promotion" ||
      savedMode === "newItems" ||
      savedMode === "seasonal"
    ) {
      setMode(savedMode);
    } else if (savedMode === "deals") {
      setMode(savedDeals === "clearance" || savedDeals === "ndh" ? "ndh" : "promotion");
    } else if (savedMode === "picks") {
      setMode(savedPicks === "seasonal" && SEASONAL_TAB_ENABLED ? "seasonal" : "newItems");
    } else if (savedMode === "vegesFruits") {
      setMode("newItems");
    } else {
      setMode("catalog");
    }

    const queryMode = new URLSearchParams(window.location.search).get("mode");
    const resolvedQueryMode = queryMode === "clearance" ? "ndh" : queryMode;
    if (
      resolvedQueryMode === "catalog" ||
      resolvedQueryMode === "promotion" ||
      resolvedQueryMode === "ndh" ||
      resolvedQueryMode === "newItems" ||
      (resolvedQueryMode === "seasonal" && SEASONAL_TAB_ENABLED) ||
      (resolvedQueryMode === "search" && QUICK_ORDER_ENABLED)
    ) {
      setMode(resolvedQueryMode);
      localStorage.setItem("order_mode", resolvedQueryMode);
    }
  }, []);

  const changeLang = (next: Lang) => {
    setLang(next);
    localStorage.setItem("lang", next);
  };

  const changeMode = (next: OrderMode) => {
    let resolved = next;
    if (resolved === "clearance") resolved = "ndh";
    if (!QUICK_ORDER_ENABLED && resolved === "search") resolved = "catalog";
    if (!SEASONAL_TAB_ENABLED && resolved === "seasonal") resolved = "catalog";
    setMode(resolved);
    localStorage.setItem("order_mode", resolved);
    if (resolved !== "catalog") setCatalogFiltersOpen(false);
    dismissFloatingNotice();
  };

  const setFullscreenMode = async (next: boolean) => {
    setFullscreen(next);
    try {
      if (next) {
        await mainRef.current?.requestFullscreen?.();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      /* CSS-only fullscreen still works */
    }
  };

  const toggleFullscreen = () => {
    void setFullscreenMode(!fullscreen);
  };

  useEffect(() => {
    const syncFullscreen = () => {
      setFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && fullscreen && !document.fullscreenElement) {
        setFullscreen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [fullscreen]);

  useEffect(() => {
    autoLoadedRef.current = autoLoaded;
  }, [autoLoaded]);

  useEffect(() => {
    if (!deviceIdRef.current) {
      deviceIdRef.current = getOrCreateOrderDeviceId();
    }
  }, []);

  useEffect(() => {
    draftSnapshotRef.current = {
      accountNo,
      storeName,
      phone,
      orderEmail,
      note,
      cart,
      catalogQtyMap,
      catalogUnitMap,
    };
  }, [accountNo, storeName, phone, orderEmail, note, cart, catalogQtyMap, catalogUnitMap]);

  useEffect(() => {
    setAutoLoaded(false);
    setInvoicePricingEnabled(false);
    setInvoicePriceEntries({});
  }, [accountNo]);

  useEffect(() => {
    const session = readCustomerSession();

    if (!session?.accountNo) {
      router.replace("/");
      return;
    }

    setAccountNo(session.accountNo);
    setStoreName(session.storeName || "");
    setOrderEmail(resolveCustomerOrderEmail(session.orderEmail || ""));
    setReady(true);
  }, [router]);

  const loadRecentAndHistory = async (acct: string) => {
    try {
      const recentRes = await fetch(`/api/recent-items?accountNo=${encodeURIComponent(acct)}`, { cache: "no-store" });
      const recentData = await recentRes.json();
      if (recentRes.ok && Array.isArray(recentData.recentItems)) setRecentItems(recentData.recentItems);
    } catch {}

    try {
      const historyRes = await fetch(`/api/order-history?accountNo=${encodeURIComponent(acct)}`, { cache: "no-store" });
      const historyData = await historyRes.json();
      if (historyRes.ok && Array.isArray(historyData.history)) setOrderHistory(historyData.history);
    } catch {}
  };

  useEffect(() => {
    if (!ready || !accountNo || autoLoaded) return;

    const applySharedDraft = (draft: OrderDraftPayload, opts?: { keepClearance?: boolean }) => {
      const normalized = ensureDeviceCarts(draft) || normalizeOrderDraft(accountNo, draft);
      const deviceId = deviceIdRef.current || getOrCreateOrderDeviceId();
      deviceIdRef.current = deviceId;
      cloudDraftRef.current = normalized;
      deviceQtyMapRef.current = {
        ...(normalized.deviceCarts?.[deviceId]?.catalogQtyMap || {}),
      };
      lastCloudUpdatedAtRef.current = String(normalized.updatedAt || "");
      cartDirtyRef.current = false;
      setPhone(normalized.phone || "");
      setNote(normalized.note || "");
      const map = buildCatalogQtyMapFromDraft(normalized);
      setCatalogQtyMap(map);
      setCatalogUnitMap(
        normalized.catalogUnitMap && typeof normalized.catalogUnitMap === "object"
          ? { ...normalized.catalogUnitMap }
          : {}
      );
      if (!opts?.keepClearance) setClearanceQtyMap({});
      setCart(cartItemsFromQtyMap(map));
      localStorage.setItem(`draft_${accountNo}`, JSON.stringify(normalized));
    };

    const loadDrafts = async () => {
      let localParsed: OrderDraftPayload | null = null;
      let cloudParsed: OrderDraftPayload | null = null;
      let cloudExplicitlyEmpty = false;
      if (!deviceIdRef.current) {
        deviceIdRef.current = getOrCreateOrderDeviceId();
      }

      const localDraft = localStorage.getItem(`draft_${accountNo}`);
      if (localDraft) {
        try {
          localParsed = normalizeOrderDraft(accountNo, JSON.parse(localDraft));
        } catch {}
      }

      try {
        const res = await fetch(`/api/load-draft?accountNo=${encodeURIComponent(accountNo)}`, { method: "GET", cache: "no-store" });
        const data = await res.json();
        if (res.ok) {
          if (data?.draft) {
            cloudParsed = normalizeOrderDraft(accountNo, data.draft);
          } else {
            // Cloud draft deleted (other device submitted/cleared) — do not revive from localStorage.
            cloudExplicitlyEmpty = true;
          }
        }
      } catch {}

      if (cloudExplicitlyEmpty) {
        try {
          localStorage.removeItem(`draft_${accountNo}`);
        } catch {
          /* ignore */
        }
        cloudDraftRef.current = null;
        deviceQtyMapRef.current = {};
        lastCloudUpdatedAtRef.current = "";
        cartDirtyRef.current = false;
        lastSavedDraftFingerprintRef.current = draftSaveFingerprint({
          catalogQtyMap: {},
          deviceQtyMap: {},
        });
        lastPostedPhoneRef.current = "";
      } else {
        const merged = mergeOrderDrafts(localParsed, cloudParsed);
        if (merged) {
          applySharedDraft(merged);
          if (countDraftItems(merged) > 0) {
            showTransientToast(t.loadedDraft);
          }

          lastSavedDraftFingerprintRef.current = draftSaveFingerprint({
            storeName: merged.storeName,
            phone: merged.phone,
            note: merged.note,
            orderEmail: merged.orderEmail,
            catalogQtyMap: buildCatalogQtyMapFromDraft(merged),
            catalogUnitMap: merged.catalogUnitMap,
            deviceQtyMap: deviceQtyMapRef.current,
            removedSkus: merged.removedSkus,
          });
          lastPostedPhoneRef.current = String(merged.phone || "").trim();

          if (!cloudParsed || !cloudDraftsEquivalent(merged, cloudParsed)) {
            try {
              await fetch("/api/save-draft", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  ...merged,
                  deviceId: deviceIdRef.current,
                  deviceQtyMap: deviceQtyMapRef.current,
                  allowClear: countDraftItems(merged) === 0,
                }),
              });
            } catch {}
          }
        }
      }

      try {
        const profileRes = await fetch(
          `/api/customer-profile?accountNo=${encodeURIComponent(accountNo)}`,
          { cache: "no-store" }
        );
        const profileData = await profileRes.json();
        if (profileRes.ok) {
          if (profileData?.orderEmail) {
            const resolved = resolveCustomerOrderEmail(profileData.orderEmail);
            setOrderEmail(resolved);
            updateCustomerOrderEmail(resolved);
          }
          if (profileData?.invoicePricing) {
            setInvoicePricingEnabled(true);
            try {
              const priceRes = await fetch(
                `/api/customer-invoice-prices?accountNo=${encodeURIComponent(accountNo)}`,
                { cache: "no-store" }
              );
              const priceData = await priceRes.json();
              if (priceRes.ok && priceData?.enabled && priceData?.prices) {
                setInvoicePriceEntries(priceData.prices);
              } else {
                setInvoicePriceEntries({});
              }
            } catch {
              setInvoicePriceEntries({});
            }
          } else {
            setInvoicePricingEnabled(false);
            setInvoicePriceEntries({});
          }
        }
      } catch {}

      await loadRecentAndHistory(accountNo);
      setAutoLoaded(true);
      // Do not auto-focus SKU input on mobile; prevents page from jumping.
    };

    loadDrafts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, accountNo, autoLoaded]);

  useEffect(() => {
    if (!ready || !accountNo || !autoLoaded) return;

    const deviceId = deviceIdRef.current || getOrCreateOrderDeviceId();
    deviceIdRef.current = deviceId;
    const editAt = lastLocalEditAtRef.current;
    const draft = normalizeOrderDraft(accountNo, {
      storeName,
      phone,
      orderEmail,
      note,
      cart,
      catalogQtyMap,
      catalogUnitMap,
      deviceCarts: {
        ...(cloudDraftRef.current?.deviceCarts || {}),
        [deviceId]: {
          catalogQtyMap: deviceQtyMapRef.current,
          updatedAt: new Date().toISOString(),
        },
      },
      removedSkus: cloudDraftRef.current?.removedSkus,
      itemAddedAt: cloudDraftRef.current?.itemAddedAt,
      updatedAt: new Date().toISOString(),
    });
    localStorage.setItem(`draft_${accountNo}`, JSON.stringify(draft));

    const timer = setTimeout(async () => {
      const allowClear = countDraftItems(draft) === 0;
      const saveBody = {
        ...draft,
        // Authoritative shared cart from UI — not re-aggregated peer leftovers.
        desiredSharedQtyMap: catalogQtyMap,
        catalogQtyMap,
        catalogUnitMap,
        deviceId,
        deviceQtyMap: deviceQtyMapRef.current,
        removedSkus: cloudDraftRef.current?.removedSkus,
        allowClear,
      };
      const fingerprint = draftSaveFingerprint({
        storeName: draft.storeName,
        phone: draft.phone,
        note: draft.note,
        orderEmail: draft.orderEmail,
        catalogQtyMap,
        catalogUnitMap,
        deviceQtyMap: deviceQtyMapRef.current,
        removedSkus: cloudDraftRef.current?.removedSkus,
      });

      if (fingerprint !== lastSavedDraftFingerprintRef.current) {
        try {
          const res = await fetch("/api/save-draft", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(saveBody),
          });
          if (!res.ok) throw new Error("save failed");
          lastSavedDraftFingerprintRef.current = fingerprint;
          const data = await res.json();
          if (data?.draft) {
            const normalized = ensureDeviceCarts(data.draft) || normalizeOrderDraft(accountNo, data.draft);
            // Newer local edits while this save was in flight — keep UI; next autosave will sync.
            if (lastLocalEditAtRef.current > editAt) {
              const localRemoved = cloudDraftRef.current?.removedSkus || {};
              let merged: OrderDraftPayload = normalized;
              for (const [sku, at] of Object.entries(localRemoved)) {
                if (!catalogQtyMap[sku]) {
                  merged = markSkuRemovedInDraft(merged, sku, at) || merged;
                }
              }
              cloudDraftRef.current = merged;
              return;
            }
            cloudDraftRef.current = normalized;
            deviceQtyMapRef.current = {
              ...(normalized.deviceCarts?.[deviceId]?.catalogQtyMap || {}),
            };
            lastCloudUpdatedAtRef.current = String(normalized.updatedAt || "");
            cartDirtyRef.current = false;
            localStorage.setItem(`draft_${accountNo}`, JSON.stringify(normalized));
            const shared = buildCatalogQtyMapFromDraft(normalized);
            setCatalogQtyMap((prev) => {
              const same =
                Object.keys(prev).length === Object.keys(shared).length &&
                Object.entries(shared).every(([sku, qty]) => prev[sku] === qty);
              return same ? prev : shared;
            });
            setCart((prev) => {
              const sales = saleMapsFromCart(prev);
              const next = buildCartDisplayItems({ catalog: shared, ...sales });
              return cartRowsEqual(prev, next) ? prev : next;
            });
          }
        } catch {
          try {
            await fetch("/api/save-draft", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(saveBody),
            });
            lastSavedDraftFingerprintRef.current = fingerprint;
          } catch {
            /* localStorage backup already written above */
          }
        }
      }

      const phoneTrim = phone.trim();
      if (lastPostedPhoneRef.current !== phoneTrim) {
        try {
          await fetch("/api/customer-profile", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              accountNo,
              phone: phoneTrim,
            }),
          });
          lastPostedPhoneRef.current = phoneTrim;
        } catch {}
      }
    }, 4000);

    return () => clearTimeout(timer);
  }, [ready, accountNo, storeName, phone, orderEmail, note, cart, catalogQtyMap, catalogUnitMap, autoLoaded]);

  useEffect(() => {
    if (!ready || !accountNo) return;

    const flushDraft = () => {
      if (!autoLoadedRef.current) return;

      const snapshot = draftSnapshotRef.current;
      if (!snapshot.accountNo) return;
      const deviceId = deviceIdRef.current || getOrCreateOrderDeviceId();

      const payload = normalizeOrderDraft(snapshot.accountNo, {
        ...snapshot,
        deviceCarts: {
          ...(cloudDraftRef.current?.deviceCarts || {}),
          [deviceId]: {
            catalogQtyMap: deviceQtyMapRef.current,
            updatedAt: new Date().toISOString(),
          },
        },
        removedSkus: cloudDraftRef.current?.removedSkus,
        updatedAt: new Date().toISOString(),
      });

      localStorage.setItem(`draft_${snapshot.accountNo}`, JSON.stringify(payload));

      const fingerprint = draftSaveFingerprint({
        storeName: payload.storeName,
        phone: payload.phone,
        note: payload.note,
        orderEmail: payload.orderEmail,
        catalogQtyMap: snapshot.catalogQtyMap || payload.catalogQtyMap,
        catalogUnitMap: snapshot.catalogUnitMap || payload.catalogUnitMap,
        deviceQtyMap: deviceQtyMapRef.current,
        removedSkus: cloudDraftRef.current?.removedSkus,
      });

      if (fingerprint !== lastSavedDraftFingerprintRef.current && typeof navigator.sendBeacon === "function") {
        const body = JSON.stringify({
          ...payload,
          desiredSharedQtyMap: snapshot.catalogQtyMap || payload.catalogQtyMap,
          catalogQtyMap: snapshot.catalogQtyMap || payload.catalogQtyMap,
          deviceId,
          deviceQtyMap: deviceQtyMapRef.current,
          removedSkus: cloudDraftRef.current?.removedSkus,
          allowClear: countDraftItems(payload) === 0,
        });
        navigator.sendBeacon("/api/save-draft", new Blob([body], { type: "application/json" }));
        lastSavedDraftFingerprintRef.current = fingerprint;
      }

      const phoneTrim = String(snapshot.phone || "").trim();
      if (lastPostedPhoneRef.current !== phoneTrim) {
        try {
          void fetch("/api/customer-profile", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              accountNo: snapshot.accountNo,
              phone: phoneTrim,
            }),
            keepalive: true,
          });
          lastPostedPhoneRef.current = phoneTrim;
        } catch {
          /* ignore */
        }
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushDraft();
    };

    window.addEventListener("pagehide", flushDraft);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.removeEventListener("pagehide", flushDraft);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [ready, accountNo]);

  // Pull the shared cart so the other person's adds show up without refresh.
  useEffect(() => {
    if (!ready || !accountNo || !autoLoaded) return;

    const pullSharedCart = async () => {
      if (cartDirtyRef.current) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      try {
        const res = await fetch(`/api/load-draft?accountNo=${encodeURIComponent(accountNo)}`, {
          method: "GET",
          cache: "no-store",
        });
        const data = await res.json();
        if (!res.ok) return;

        // Peer submitted/cleared — drop local shared cart (keep Near Date Sale session lines).
        if (!data?.draft) {
          const hadSharedCart =
            Boolean(lastCloudUpdatedAtRef.current) ||
            Boolean(cloudDraftRef.current) ||
            Object.keys(deviceQtyMapRef.current).length > 0;
          if (hadSharedCart && !cartDirtyRef.current) {
            cloudDraftRef.current = null;
            deviceQtyMapRef.current = {};
            lastCloudUpdatedAtRef.current = "";
            cartDirtyRef.current = false;
            setCatalogQtyMap({});
            setCart((prev) => {
              const sales = saleMapsFromCart(prev);
              return buildCartDisplayItems({ catalog: {}, ...sales });
            });
            try {
              localStorage.removeItem(`draft_${accountNo}`);
            } catch {
              /* ignore */
            }
          }
          return;
        }

        const normalized = ensureDeviceCarts(data.draft) || normalizeOrderDraft(accountNo, data.draft);
        const updatedAt = String(normalized.updatedAt || "");
        if (!updatedAt || updatedAt === lastCloudUpdatedAtRef.current) return;
        if (cartDirtyRef.current) return;

        const deviceId = deviceIdRef.current || getOrCreateOrderDeviceId();
        cloudDraftRef.current = normalized;
        deviceQtyMapRef.current = {
          ...(normalized.deviceCarts?.[deviceId]?.catalogQtyMap || {}),
        };
        lastCloudUpdatedAtRef.current = updatedAt;
        const shared = buildCatalogQtyMapFromDraft(normalized);
        setCatalogQtyMap((prev) => {
          const same =
            Object.keys(prev).length === Object.keys(shared).length &&
            Object.entries(shared).every(([sku, qty]) => prev[sku] === qty);
          return same ? prev : shared;
        });
        setCart((prev) => {
          // Keep Near Date / NDH session lines; replace catalog portion via buildCartDisplayItems.
          const sales = saleMapsFromCart(prev);
          const next = buildCartDisplayItems({ catalog: shared, ...sales });
          return cartRowsEqual(prev, next) ? prev : next;
        });
        localStorage.setItem(`draft_${accountNo}`, JSON.stringify(normalized));
      } catch {
        /* ignore poll errors */
      }
    };

    const pullFavoriteSkus = async () => {
      if (favoriteDirtyRef.current) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      try {
        const res = await fetch(
          `/api/favorite-skus?accountNo=${encodeURIComponent(accountNo)}`,
          { method: "GET", cache: "no-store" }
        );
        const data = await res.json();
        if (!res.ok || !data?.favorites) return;
        const cloud = data.favorites as FavoriteSkusPayload;
        if (!cloud.updatedAt || cloud.updatedAt <= favoriteUpdatedAtRef.current) return;
        if (favoriteDirtyRef.current) return;
        favoriteUpdatedAtRef.current = cloud.updatedAt;
        setFavoriteSkus(cloud.skus);
        saveFavoriteSkusPayload(accountNo, cloud);
      } catch {
        /* ignore poll errors */
      }
    };

    const pullShared = () => {
      void pullSharedCart();
      void pullFavoriteSkus();
    };

    const timer = setInterval(pullShared, 12000);
    const onVisible = () => {
      if (document.visibilityState === "visible") pullShared();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ready, accountNo, autoLoaded]);

  const normalizedSkuInput = useMemo(() => skuInput.trim().toUpperCase(), [skuInput]);

  const matchedItems = useMemo(() => {
    if (!normalizedSkuInput) return [];
    const q = normalizedSkuInput;

    return catalog
      .map((item) => ({ item, score: scoreCatalogSearchQuery(item, q) }))
      .filter((x) => x.score >= 0)
      .filter((x) => isCustomerVisibleCatalogItem(x.item))
      .filter((x) => (showAvailableOnly ? passesAvailableFilter(x.item) : true))
      .sort((a, b) => {
        const aNormal = isOrderableItem(a.item);
        const bNormal = isOrderableItem(b.item);
        if (aNormal !== bNormal) return aNormal ? -1 : 1;
        if (b.score !== a.score) return b.score - a.score;
        return compareCatalogForDisplay(a.item, b.item);
      })
      .map((x) => x.item)
      .slice(0, 60);
  }, [normalizedSkuInput, showAvailableOnly, catalogVersion]);

  const catalogBrowseBase = useMemo(() => {
    const visible = catalog.filter((item) => isCustomerVisibleCatalogItem(item));
    if (!showAvailableOnly) return visible;
    return visible.filter((item) => passesAvailableFilter(item));
  }, [catalogVersion, showAvailableOnly, passesAvailableFilter]);

  const brandSplit = useMemo(
    () => splitBrandFilters(catalogBrowseBase),
    [catalogBrowseBase]
  );

  const newItemCount = useMemo(
    () => catalogBrowseBase.filter((item) => isNewItem(item)).length,
    [catalogBrowseBase]
  );

  const newItemCatalogItems = useMemo(
    () =>
      filterItemsBySearchQuery(
        catalogBrowseBase.filter((item) => isNewItem(item)).sort(compareCatalogByNewestImport),
        catalogSearch
      ),
    [catalogBrowseBase, catalogSearch]
  );

  const visiblePromotionItems = useMemo(
    () => filterItemsBySearchQuery(promotionItems, catalogSearch),
    [promotionItems, catalogSearch]
  );

  const visibleNdhItems = useMemo(
    () => filterItemsBySearchQuery(ndhItems, catalogSearch),
    [ndhItems, catalogSearch]
  );

  const seasonalCatalogItems = useMemo(() => {
    // Curated Seasonal list must stay visible even when SKUs are SEASONAL or
    // READYTOORDER (hidden from Catalog) or when "Available only" is on.
    const bySku = new Map(
      catalog.map((item) => [String(item.sku || "").toUpperCase(), item])
    );
    return seasonalItems.map((row) => {
      const sku = String(row.sku || "").toUpperCase();
      const fromCatalog = bySku.get(sku);
      return fromCatalog ? { ...row, ...fromCatalog, sku } : { ...row, sku };
    });
  }, [seasonalItems, catalogVersion]);

  const seasonalCount = seasonalCatalogItems.length;

  const [invoiceFrequentSkus, setInvoiceFrequentSkus] = useState<string[]>([]);

  useEffect(() => {
    if (!accountNo) return;
    const inCart = new Set<string>();
    for (const [sku, qty] of Object.entries(catalogQtyMap || {})) {
      if (Number(qty) > 0) inCart.add(sku.toUpperCase());
    }
    for (const [sku, qty] of Object.entries(clearanceQtyMap || {})) {
      if (Number(qty) > 0) inCart.add(sku.toUpperCase());
    }
    for (const [key, qty] of Object.entries(ndhQtyMap || {})) {
      if (Number(qty) > 0) inCart.add(key.split("::")[0].toUpperCase());
    }
    for (const row of cart || []) {
      if (Number(row.qty) > 0) inCart.add(String(row.sku || "").toUpperCase());
    }
    const cartParam = Array.from(inCart).join(",");
    void fetch(
      `/api/recommended-cart-skus?accountNo=${encodeURIComponent(accountNo)}&cart=${encodeURIComponent(cartParam)}`,
      { cache: "no-store" }
    )
      .then((r) => r.json())
      .then((j) => {
        if (Array.isArray(j?.rows)) {
          setInvoiceFrequentSkus(j.rows.map((row: { sku: string }) => String(row.sku).toUpperCase()));
        }
      })
      .catch(() => setInvoiceFrequentSkus([]));
  }, [accountNo, cart, catalogQtyMap, clearanceQtyMap, ndhQtyMap]);

  const recommendedSkuSet = useMemo(() => {
    const skuSet = new Set<string>();

    for (const item of recentItems) {
      const sku = item.sku?.toUpperCase();
      if (sku) skuSet.add(sku);
    }

    for (const order of orderHistory) {
      for (const item of order.items || []) {
        const sku = item.sku?.toUpperCase();
        if (sku) skuSet.add(sku);
      }
    }

    for (const sku of invoiceFrequentSkus) {
      if (sku) skuSet.add(sku);
    }

    return skuSet;
  }, [orderHistory, recentItems, invoiceFrequentSkus]);

  const recommendedItemCount = useMemo(
    () =>
      catalogBrowseBase.filter(
        (item) => recommendedSkuSet.has(item.sku?.toUpperCase() || "") && !isNewItem(item)
      ).length,
    [catalogBrowseBase, recommendedSkuSet]
  );

  const frequentCatalogItems = useMemo(
    () =>
      invoiceFrequentSkus
        .map((sku) => getCatalogItemBySku(sku))
        .filter((item): item is CatalogItem => Boolean(item))
        .filter((item) => isCustomerVisibleCatalogItem(item))
        .filter((item) => (showAvailableOnly ? passesAvailableFilter(item) : true))
        .slice(0, 14),
    [invoiceFrequentSkus, showAvailableOnly, catalogVersion]
  );

  const cycleQuickOrderMatch = (direction: 1 | -1) => {
    if (matchedItems.length === 0) return;
    const currentIndex = selectedItem
      ? matchedItems.findIndex((item) => item.sku === selectedItem.sku)
      : -1;
    const nextIndex =
      direction === 1
        ? currentIndex < 0
          ? 0
          : Math.min(currentIndex + 1, matchedItems.length - 1)
        : currentIndex < 0
          ? 0
          : Math.max(currentIndex - 1, 0);
    const next = matchedItems[nextIndex];
    if (!next) return;
    setSelectedItem(next);
    setSkuInput(next.sku || "");
  };

  const favoriteItemCount = useMemo(
    () => catalogBrowseBase.filter((item) => favoriteSkuSet.has(item.sku?.toUpperCase() || "")).length,
    [catalogBrowseBase, favoriteSkuSet]
  );

  const activeCatalogFilterCount = useMemo(() => {
    let count = 0;
    if (showAvailableOnly) count += 1;
    if (categoryFilters.length > 0) count += 1;
    if (brandFilter !== "ALL") count += 1;
    if (catalogShowRecommendedOnly) count += 1;
    if (catalogShowSelectedOnly) count += 1;
    if (catalogShowFavoritesOnly) count += 1;
    return count;
  }, [
    brandFilter,
    catalogShowFavoritesOnly,
    catalogShowRecommendedOnly,
    catalogShowSelectedOnly,
    categoryFilters,
    showAvailableOnly,
  ]);

  const orderableCatalogItems = useMemo(() => {
    const q = catalogSearch.trim().toUpperCase();

    return catalogBrowseBase
      .filter((item) => {
        const sku = (item.sku || "").toUpperCase();
        if (catalogShowSelectedOnly && Number(catalogQtyMap[sku] || 0) <= 0) return false;
        if (catalogShowFavoritesOnly && !favoriteSkuSet.has(sku)) return false;
        if (!productMatchesCategoryFilters(item, categoryFilters)) return false;
        if (brandFilter !== "ALL" && !brandMatchesFilter(item.brand, brandFilter)) return false;
        if (catalogShowRecommendedOnly && !recommendedSkuSet.has(sku)) return false;
        return true;
      })
      .filter((item) => {
        if (!q) return true;
        return scoreCatalogSearchQuery(item, q) >= 0;
      })
      .sort((a, b) => {
        // Do not pin favorites to the top — starring would jump the card/scroll.
        const aNormal = isOrderableItem(a);
        const bNormal = isOrderableItem(b);
        if (aNormal !== bNormal) return aNormal ? -1 : 1;
        if (q) {
          const scoreDiff = scoreCatalogSearchQuery(b, q) - scoreCatalogSearchQuery(a, q);
          if (scoreDiff) return scoreDiff;
        }
        return compareCatalogForDisplay(a, b);
      });
  }, [
    catalogSearch,
    categoryFilters,
    brandFilter,
    catalogQtyMap,
    catalogBrowseBase,
    catalogShowSelectedOnly,
    catalogShowFavoritesOnly,
    catalogShowRecommendedOnly,
    recommendedSkuSet,
    favoriteSkuSet,
  ]);

  useEffect(() => {
    if (brandFilter !== "ALL" && !isKnownBrandFilter(brandSplit, brandFilter)) {
      setBrandFilter("ALL");
    }
  }, [brandFilter, brandSplit]);

  const qtyMaps = useMemo(
    (): QtyMaps => ({ catalog: catalogQtyMap, clearance: clearanceQtyMap, ndh: ndhQtyMap }),
    [catalogQtyMap, clearanceQtyMap, ndhQtyMap]
  );

  const cartDisplayItems = useMemo(
    () =>
      attachSellUnits(buildCartDisplayItems(qtyMaps), catalogUnitMap, (sku) => getCatalogItemBySku(sku) || {}),
    [qtyMaps, catalogUnitMap, catalogVersion]
  );

  const cartItemCount = useMemo(() => countCartLines(qtyMaps), [qtyMaps]);

  useEffect(() => {
    if (cartItemCount === 0) setShowCart(false);
  }, [cartItemCount]);

  const totalCases = useMemo(() => countTotalCases(qtyMaps), [qtyMaps]);

  const palletEstimate = useMemo(
    () => estimateOrderPallets(cartDisplayItems, (sku) => getCatalogItemBySku(sku)),
    [cartDisplayItems, catalogVersion]
  );

  const blockAddForSku = (cleanSku: string) => {
    const catalogItem = getCatalogItemBySku(cleanSku);
    if (!catalogItem) {
      alert(`${cleanSku} is not in the catalog.`);
      return true;
    }
    if (!isOrderableItem(catalogItem)) {
      alert(formatOrderNotAvailableMessage(cleanSku, catalogItem.status, t));
      return true;
    }
    if (isProductOrderingBlocked(catalogItem)) {
      alert(
        t.statusWarning
          .replace("{sku}", cleanSku)
          .replace("{status}", String(catalogItem.status || "UNAVAILABLE").trim().toUpperCase() || "UNAVAILABLE")
      );
      return true;
    }
    return false;
  };

  const applyQtyState = (next: QtyMaps) => {
    setCatalogQtyMap(next.catalog);
    setClearanceQtyMap(next.clearance);
    setNdhQtyMap(next.ndh || {});
    setCart(buildCartDisplayItems(next));
  };

  const syncDeviceContribution = (sku: string, desiredTotal: number) => {
    const deviceId = deviceIdRef.current || getOrCreateOrderDeviceId();
    deviceIdRef.current = deviceId;
    const myQty = deviceQtyForSharedTotal(cloudDraftRef.current, deviceId, sku, desiredTotal);
    const nextDevice = { ...deviceQtyMapRef.current };
    if (myQty > 0) nextDevice[sku] = String(myQty);
    else delete nextDevice[sku];
    deviceQtyMapRef.current = nextDevice;
    lastLocalEditAtRef.current = Date.now();
    cartDirtyRef.current = true;

    // Tombstone + scrub peer slices immediately so autosave/poll cannot revive the line.
    if (desiredTotal <= 0) {
      cloudDraftRef.current = markSkuRemovedInDraft(cloudDraftRef.current, sku);
    } else {
      cloudDraftRef.current = markSkuReaddedInDraft(cloudDraftRef.current, sku);
    }
  };

  /** Keep deviceCarts/tombstones aligned when bulk-updating the shared catalog map. */
  const syncDeviceContributionsForCatalogMap = (
    nextCatalog: Record<string, string>,
    options?: { replace?: boolean }
  ) => {
    const replace = Boolean(options?.replace);
    const previous = {
      ...buildCatalogQtyMapFromDraft(cloudDraftRef.current),
      ...catalogQtyMap,
    };

    if (replace) {
      for (const sku of Object.keys(previous)) {
        if (!nextCatalog[sku]) syncDeviceContribution(sku, 0);
      }
    }

    for (const [sku, qty] of Object.entries(nextCatalog)) {
      const cleanSku = sku.trim().toUpperCase();
      const total = Math.max(0, Math.floor(Number(qty) || 0));
      if (!cleanSku) continue;
      if (!replace && previous[cleanSku] === String(total)) continue;
      syncDeviceContribution(cleanSku, total);
    }
  };

  const setQtyForSku = (sku: string, value: string, source: QtySource = "normal", expiryDate?: string) => {
    const cleanSku = sku.trim().toUpperCase();
    const parsed = sanitizeQtyInput(value);
    if (parsed.ignore) return;
    const cleanQty = parsed.qty;

    if (source !== "ndh" && cleanQty && Number(cleanQty) > 0 && blockAddForSku(cleanSku)) {
      return;
    }

    if (source === "normal") {
      syncDeviceContribution(cleanSku, Number(cleanQty) || 0);
    }

    applyQtyState(applyQtySet(qtyMaps, cleanSku, cleanQty, source, expiryDate));
  };

  const getPromoRemainingForSku = (cleanSku: string) => {
    const promo = promotionItems.find((p) => p.sku?.toUpperCase() === cleanSku);
    if (!promo) return null;
    if (promo.remainingQty === null || promo.remainingQty === undefined) {
      if (promo.promoQty && promo.promoQty > 0) {
        return Math.max(0, promo.promoQty - (promo.soldQty || 0));
      }
      return null;
    }
    return promo.remainingQty;
  };

  const getClearanceRemainingForSku = (cleanSku: string) => {
    const item = clearanceItems.find((p) => p.sku?.toUpperCase() === cleanSku);
    if (!item) return null;
    if (item.remainingQty === null || item.remainingQty === undefined) {
      if (item.clearanceQty && item.clearanceQty > 0) {
        return Math.max(0, item.clearanceQty - (item.soldQty || 0));
      }
      return null;
    }
    return item.remainingQty;
  };

  const getNdhRemainingForSku = (cleanSku: string, expiryDate?: string) => {
    const item = ndhItems.find(
      (p) =>
        p.sku?.toUpperCase() === cleanSku &&
        (!expiryDate || String(p.expiryDate || "") === String(expiryDate || ""))
    );
    if (!item) return null;
    if (item.remainingQty === null || item.remainingQty === undefined) {
      if (item.clearanceQty && item.clearanceQty > 0) {
        return Math.max(0, item.clearanceQty - (item.soldQty || 0));
      }
      return null;
    }
    return item.remainingQty;
  };

  const orderReviewWarnings = useMemo(() => {
    const warnings: string[] = [];

    for (const item of expandOrderSubmitLines(qtyMaps)) {
      const cleanSku = item.sku.toUpperCase();
      const qty = Number(item.qty || 0);
      const catalogItem = getCatalogItemBySku(cleanSku);

      if (qty >= 100) warnings.push(t.highQtyWarning.replace("{sku}", cleanSku).replace("{qty}", String(qty)));
      // Unavailable / discontinued SKUs are shown in a dedicated review banner.

      if (item.ndh) {
        const ndhRemaining = getNdhRemainingForSku(cleanSku, item.expiryDate);
        if (ndhRemaining !== null && qty > ndhRemaining) {
          warnings.push(t.ndhQtyWarning.replace("{sku}", cleanSku).replace("{qty}", String(ndhRemaining)));
        }
        const ndh = ndhItems.find(
          (c) => c.sku?.toUpperCase() === cleanSku && String(c.expiryDate || "") === String(item.expiryDate || "")
        );
        if (ndh?.daysUntilExpiry != null && ndh.daysUntilExpiry <= 7 && ndh.daysUntilExpiry >= 0) {
          warnings.push(`${cleanSku} (${ndh.expiryDate}): NDH expires in ${ndh.daysUntilExpiry} day(s).`);
        }
        continue;
      }

      if (item.nhItems) {
        const clearanceRemaining = getClearanceRemainingForSku(cleanSku);
        if (clearanceRemaining !== null && qty > clearanceRemaining) {
          warnings.push(t.clearanceQtyWarning.replace("{sku}", cleanSku).replace("{qty}", String(clearanceRemaining)));
        }
        const clearance = clearanceItems.find((c) => c.sku?.toUpperCase() === cleanSku);
        if (clearance?.daysUntilExpiry != null && clearance.daysUntilExpiry <= 7 && clearance.daysUntilExpiry >= 0) {
          warnings.push(`${cleanSku}: clearance expires in ${clearance.daysUntilExpiry} day(s).`);
        }
        continue;
      }

      const limitedQty = Number(String(catalogItem?.limitedQty || "").replace(/[^0-9]/g, ""));
      const promoRemaining = getPromoRemainingForSku(cleanSku);
      if (limitedQty > 0 && qty > limitedQty) warnings.push(t.limitedQtyWarning.replace("{sku}", cleanSku).replace("{qty}", String(limitedQty)));
      if (promoRemaining !== null && qty > promoRemaining) warnings.push(t.promoQtyWarning.replace("{sku}", cleanSku).replace("{qty}", String(promoRemaining)));

      const promo = promotionItems.find((p) => p.sku?.toUpperCase() === cleanSku);
      if (promo?.buyQty && promo?.getQtyFree && qty > 0) {
        const pack = promo.buyQty + promo.getQtyFree;
        if (qty % pack !== 0) {
          warnings.push(
            t.promoBogoQtyWarning
              .replace("{sku}", cleanSku)
              .replace("{buy}", String(promo.buyQty))
              .replace("{free}", String(promo.getQtyFree))
              .replace("{pack}", String(pack))
              .replace("{qty}", String(qty))
          );
        }
      }

      if (promo?.endDate) {
        const end = new Date(promo.endDate);
        const daysLeft = Math.ceil((end.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
        if (daysLeft >= 0 && daysLeft <= 7) {
          warnings.push(`${cleanSku}: promotion ends in ${daysLeft} day(s).`);
        }
      }
    }

    return warnings;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qtyMaps, promotionItems, clearanceItems, ndhItems, t]);

  const promoSkuSet = useMemo(
    () => new Set(promotionItems.map((item) => item.sku?.toUpperCase()).filter(Boolean) as Iterable<string>),
    [promotionItems]
  );

  const nhItemsSkuSetForOrder = useMemo(() => nhItemsSkuSet(qtyMaps), [qtyMaps]);
  const ndhSkuSetForOrder = useMemo(() => ndhSkuSet(qtyMaps), [qtyMaps]);

  const promoDealBySku = useMemo(() => {
    const map: Record<string, string> = {};
    for (const item of promotionItems) {
      const sku = item.sku?.toUpperCase();
      if (!sku) continue;
      const highlight = getPromotionDealHighlight(item, t);
      const label = formatPromotionDealReviewLabel(highlight);
      if (label) map[sku] = label;
    }
    return map;
  }, [promotionItems, t]);

  const scrollToCart = () => {
    setShowCart(true);
    requestAnimationFrame(() => {
      document.getElementById("order-cart")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  };

  const toggleCartPanel = () => {
    setShowCart((prev) => !prev);
  };

  const roundUpBogoQty = (sku: string, pack: number) => {
    const cleanSku = sku.trim().toUpperCase();
    const current = Number(catalogQtyMap[cleanSku] || 0);
    if (!pack || current <= 0) return;
    const remainder = current % pack;
    if (remainder === 0) return;
    setQtyForSku(cleanSku, String(current + (pack - remainder)));
  };

  const applyQuickQtyToSelected = (qty: string) => {
    const target = selectedItem || matchedItems[0];
    if (!target?.sku) return;
    setQtyForSku(target.sku, qty);
  };

  const adjustQtyForSku = (sku: string, delta: number, source: QtySource = "normal", expiryDate?: string) => {
    const cleanSku = sku.trim().toUpperCase();
    const current =
      source === "clearance"
        ? getClearanceQty(qtyMaps, cleanSku)
        : source === "ndh"
          ? getNdhQty(qtyMaps, cleanSku, expiryDate)
          : getCatalogQty(qtyMaps, cleanSku);
    let next = Math.max(0, current + delta);
    let appliedDelta = delta;

    if (source !== "ndh" && delta > 0 && next > 0 && current <= 0 && blockAddForSku(cleanSku)) {
      return;
    }

    if (source === "normal") {
      const promoRemaining = getPromoRemainingForSku(cleanSku);
      if (delta > 0 && promoRemaining !== null && next > promoRemaining) {
        alert(t.promoLimitAlert.replace("{sku}", cleanSku).replace("{qty}", String(promoRemaining)));
        next = promoRemaining;
        appliedDelta = next - current;
      }

      const catalogItem = getCatalogItemBySku(cleanSku);
      const limitedQty = Number(String(catalogItem?.limitedQty || "").replace(/[^0-9]/g, ""));
      if (delta > 0 && limitedQty > 0 && next > limitedQty) {
        alert(`${cleanSku} limited qty is ${limitedQty}.`);
        next = limitedQty;
        appliedDelta = next - current;
      }
    }

    if (source === "clearance" && delta > 0) {
      const clearanceRemaining = getClearanceRemainingForSku(cleanSku);
      if (clearanceRemaining !== null && next > clearanceRemaining) {
        alert(t.clearanceLimitAlert.replace("{sku}", cleanSku).replace("{qty}", String(clearanceRemaining)));
        appliedDelta = clearanceRemaining - current;
        if (appliedDelta <= 0) return;
        next = current + appliedDelta;
      }
    }

    if (source === "ndh" && delta > 0) {
      const ndhRemaining = getNdhRemainingForSku(cleanSku, expiryDate);
      if (ndhRemaining !== null && next > ndhRemaining) {
        alert(t.ndhLimitAlert.replace("{sku}", cleanSku).replace("{qty}", String(ndhRemaining)));
        appliedDelta = ndhRemaining - current;
        if (appliedDelta <= 0) return;
        next = current + appliedDelta;
      }
    }

    if (!appliedDelta) return;

    if (source === "normal") {
      syncDeviceContribution(cleanSku, next);
    }

    applyQtyState(applyQtyDelta(qtyMaps, cleanSku, appliedDelta, source, expiryDate));
  };

  const removeSkuFromOrder = (sku: string, nhItems?: boolean, ndh?: boolean, expiryDate?: string) => {
    // Catalog lines omit flags. Only clear the matching pool so removing a
    // catalog row does not wipe an independent Near Date or NDH line.
    setQtyForSku(sku, "", cartLineKind({ nhItems, ndh }), expiryDate);
  };

  const adjustCartLineQty = (sku: string, delta: number, nhItems?: boolean, ndh?: boolean, expiryDate?: string) => {
    adjustQtyForSku(sku, delta, cartLineKind({ nhItems, ndh }), expiryDate);
  };

  const updateCartLineQty = (sku: string, value: string, nhItems?: boolean, ndh?: boolean, expiryDate?: string) => {
    if (ndh) updateNdhQty(sku, value, expiryDate);
    else if (nhItems) updateClearanceQty(sku, value);
    else updateCatalogQty(sku, value);
  };

  const addAllClearanceOneCase = () => {
    let next = qtyMaps;
    for (const item of clearanceItems) {
      if (item.remainingQty === 0) continue;
      const sku = item.sku?.toUpperCase();
      if (!sku) continue;
      const catalogItem = getCatalogItemBySku(sku) || item;
      if (!isOrderableItem(catalogItem)) continue;
      if (getClearanceQty(next, sku) <= 0 && blockAddForSku(sku)) continue;

      const current = getClearanceQty(next, sku);
      let appliedDelta = 1;
      const clearanceRemaining = getClearanceRemainingForSku(sku);
      if (clearanceRemaining !== null && current + 1 > clearanceRemaining) {
        appliedDelta = clearanceRemaining - current;
        if (appliedDelta <= 0) continue;
      }
      next = applyQtyDelta(next, sku, appliedDelta, "clearance");
    }
    applyQtyState(next);
  };

  useEffect(() => {
    if (!normalizedSkuInput) {
      setSelectedItem(null);
      return;
    }

    const exactMatch =
      catalog.find((item) => item.sku?.toUpperCase() === normalizedSkuInput) ||
      findCatalogItemByScanCode(normalizedSkuInput);
    if (exactMatch && (!showAvailableOnly || passesAvailableFilter(exactMatch))) {
      setSelectedItem(exactMatch);
      return;
    }

    setSelectedItem(matchedItems.length > 0 ? matchedItems[0] : null);
  }, [normalizedSkuInput, matchedItems, showAvailableOnly]);

  const renderMobileScanButton = () => (
    <button
      type="button"
      className="order-shop-scan-btn"
      onClick={() => setBarcodeScannerOpen(true)}
      aria-label={t.scanBarcode}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" focusable="false" aria-hidden>
        <path
          d="M3 5a2 2 0 012-2h3v2H5v3H3V5zm13-2h3a2 2 0 012 2v3h-2V5h-3V3zm2 13h3v-3h2v4a2 2 0 01-2 2h-3v-2zm-13 2H5v-3H3v4a2 2 0 002 2h3v-2z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path d="M8 9h1.5v6H8V9zm3.25 0H13v6h-1.75V9zm3.25 0H18v6h-1.5V9z" fill="currentColor" />
      </svg>
    </button>
  );

  const syncCatalogQty = (sku: string, qty: string) => {
    const cleanSku = sku.trim().toUpperCase();
    const qtyNumber = Number(String(qty || "").replace(/[^0-9]/g, ""));
    if (!cleanSku || !qtyNumber || qtyNumber <= 0) return;

    setCatalogQtyMap((prev) => {
      const current = Number(prev[cleanSku] || 0);
      return { ...prev, [cleanSku]: String(current + qtyNumber) };
    });
  };

  const addSkuToCart = (sku: string, qty = "1") => {
    const finalSku = sku.trim().toUpperCase();
    if (!finalSku) return;

    const finalQty = String(qty || "").trim() || "1";
    const duplicated = cart.some((x) => x.sku.toUpperCase() === finalSku);
    if (duplicated && !confirm(`${finalSku} ${t.duplicate}`)) return;

    const currentQty = Number(catalogQtyMap[finalSku] || 0);
    const nextQty = currentQty + (Number(String(finalQty).replace(/[^0-9]/g, "")) || 1);
    adjustQtyForSku(finalSku, nextQty - currentQty, "normal");

    setSkuInput("");
    setQtyInput("");
    setSelectedItem(null);
    // Do not auto-focus SKU input; prevents page from jumping.
  };
  addSkuToCartRef.current = addSkuToCart;

  const handleBarcodeScan = useCallback(
    (raw: string) => {
      const term = catalogSearchQueryFromScan(raw);
      if (!term) return;
      setBarcodeScannerOpen(false);
      if (mode === "catalog" || mode === "promotion" || mode === "ndh" || mode === "newItems") {
        setCatalogSearch(term);
        return;
      }
      if (mode === "search") {
        const scannedItem = findCatalogItemByScanCode(raw.trim());
        if (
          scannedItem?.sku &&
          isOrderableItem(scannedItem) &&
          !isProductOrderingBlocked(scannedItem)
        ) {
          const qty = qtyInputRef.current.trim() || "1";
          addSkuToCartRef.current(scannedItem.sku, qty);
          showTransientToast(`${scannedItem.sku} +${qty}`);
          return;
        }
        setSkuInput(term);
        requestAnimationFrame(() => skuInputRef.current?.focus());
      }
    },
    [mode, showTransientToast]
  );

  const addItem = () => {
    const typedSku = skuInput.trim().toUpperCase();
    const exactMatch =
      catalog.find((item) => item.sku?.toUpperCase() === typedSku) ||
      findCatalogItemByScanCode(skuInput.trim());
    const finalItem = exactMatch || selectedItem || matchedItems[0] || null;
    const finalSku = finalItem?.sku || typedSku;
    const qty = qtyInput.trim().toUpperCase() || "1";

    if (!finalSku) {
      alert(t.enterSku);
      return;
    }

    addSkuToCart(finalSku, qty);
  };

  const addSkuFromSearch = (item: CatalogItem, qty = "1") => {
    addSkuToCart(item.sku, qty);
  };

  const updateCatalogQty = (sku: string, value: string) => {
    const parsed = sanitizeQtyInput(value);
    if (parsed.ignore) return;
    const cleanSku = sku.toUpperCase();
    const clean = parsed.qty;

    if (clean && Number(clean) > 0 && blockAddForSku(cleanSku)) {
      return;
    }

    const catalogItem = getCatalogItemBySku(cleanSku);
    const limitedQty = Number(String(catalogItem?.limitedQty || "").replace(/[^0-9]/g, ""));
    if (clean && limitedQty > 0 && Number(clean) > limitedQty) {
      alert(`${cleanSku} limited qty is ${limitedQty}.`);
      return;
    }

    const promoRemaining = getPromoRemainingForSku(cleanSku);
    if (clean && promoRemaining !== null && Number(clean) > promoRemaining) {
      alert(t.promoLimitAlert.replace("{sku}", cleanSku).replace("{qty}", String(promoRemaining)));
      setQtyForSku(cleanSku, promoRemaining ? String(promoRemaining) : "", "normal");
      return;
    }

    setQtyForSku(sku, clean, "normal");
  };

  const updateClearanceQty = (sku: string, value: string) => {
    const parsed = sanitizeQtyInput(value);
    if (parsed.ignore) return;
    const cleanSku = sku.toUpperCase();
    const clean = parsed.qty;

    if (clean && Number(clean) > 0 && blockAddForSku(cleanSku)) {
      return;
    }

    const clearanceRemaining = getClearanceRemainingForSku(cleanSku);
    const requested = Number(clean) || 0;
    if (clearanceRemaining !== null && requested > clearanceRemaining) {
      alert(t.clearanceLimitAlert.replace("{sku}", cleanSku).replace("{qty}", String(clearanceRemaining)));
      setQtyForSku(cleanSku, clearanceRemaining ? String(clearanceRemaining) : "", "clearance");
      return;
    }

    setQtyForSku(cleanSku, clean, "clearance");
  };

  const updateNdhQty = (sku: string, value: string, expiryDate?: string) => {
    const parsed = sanitizeQtyInput(value);
    if (parsed.ignore) return;
    const cleanSku = sku.toUpperCase();
    const clean = parsed.qty;

    const ndhRemaining = getNdhRemainingForSku(cleanSku, expiryDate);
    const requested = Number(clean) || 0;
    if (ndhRemaining !== null && requested > ndhRemaining) {
      alert(t.ndhLimitAlert.replace("{sku}", cleanSku).replace("{qty}", String(ndhRemaining)));
      setQtyForSku(cleanSku, ndhRemaining ? String(ndhRemaining) : "", "ndh", expiryDate);
      return;
    }

    setQtyForSku(cleanSku, clean, "ndh", expiryDate);
  };

  const adjustCatalogQty = (sku: string, delta: number) => {
    adjustQtyForSku(sku, delta, "normal");
  };

  const handleSearchQtyKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    target: (CatalogItem & { expiryDate?: string }) | null,
    qtySource: QtySource = "normal"
  ) => {
    if (!target?.sku || !isOrderSearchQtyAdjustKey(e.key)) return false;
    e.preventDefault();
    const delta = e.key === "-" || e.key === "_" ? -1 : 1;
    if (qtySource === "ndh") {
      adjustQtyForSku(target.sku, delta, "ndh", target.expiryDate);
    } else {
      adjustCatalogQty(target.sku, delta);
    }
    return true;
  };

  const adjustClearanceQty = (sku: string, delta: number) => {
    adjustQtyForSku(sku, delta, "clearance");
  };

  const adjustNdhQty = (sku: string, delta: number, expiryDate?: string) => {
    adjustQtyForSku(sku, delta, "ndh", expiryDate);
  };

  const reorderItems = (items: CartItem[]) => {
    const valid = items.filter((item) => {
      const sku = String(item.sku || "").trim().toUpperCase();
      const qty = String(item.qty || "").trim();
      return sku && qty && Number(qty) > 0;
    });

    if (valid.length === 0) {
      alert(t.noValidRows);
      return;
    }

    const orderable = valid.filter((item) => {
      if (item.ndh) return true;
      const sku = item.sku.toUpperCase();
      const catalogItem = getCatalogItemBySku(sku);
      return Boolean(catalogItem && isOrderableItem(catalogItem));
    });
    const skipped = valid.length - orderable.length;
    if (skipped > 0) {
      const unavailable = getUnavailableSubmitLines(valid);
      const detail = unavailable
        .slice(0, 8)
        .map((item) => formatOrderNotAvailableMessage(item.sku, item.status, t))
        .join("\n");
      alert(`${t.unavailableInCartTitle}\n${detail}${unavailable.length > 8 ? "\n…" : ""}`);
    }

    if (orderable.length === 0) return;

    const nextCatalog = { ...catalogQtyMap };
    for (const item of orderable) {
      const sku = item.sku.toUpperCase();
      const qtyNumber = Number(String(item.qty || "").replace(/[^0-9]/g, ""));
      if (qtyNumber > 0) {
        nextCatalog[sku] = String(Number(nextCatalog[sku] || 0) + qtyNumber);
      }
    }

    syncDeviceContributionsForCatalogMap(nextCatalog);
    setCatalogQtyMap(nextCatalog);
    setCart(buildCartDisplayItems({ catalog: nextCatalog, clearance: clearanceQtyMap, ndh: ndhQtyMap }));
    showTransientToast(`${orderable.length} ${t.items} added.`);
    // Do not auto-focus SKU input; prevents page from jumping.
  };

  const removeItem = (index: number) => {
    const target = cart[index];
    if (target?.sku) removeSkuFromOrder(target.sku);
  };

  const updateCartQty = (index: number, qty: string) => {
    const target = cart[index];
    if (!target?.sku) return;
    setQtyForSku(target.sku, qty);
  };

  const clearOrder = async () => {
    setCart([]);
    setCatalogQtyMap({});
    setClearanceQtyMap({});
    setNdhQtyMap({});
    setShowCart(false);
    setSkuInput("");
    setQtyInput("");
    setSelectedItem(null);
    deviceQtyMapRef.current = {};
    cloudDraftRef.current = null;
    cartDirtyRef.current = false;
    lastCloudUpdatedAtRef.current = "";
    showTransientToast(t.cleared);
    localStorage.removeItem(`draft_${accountNo}`);

    try {
      await fetch("/api/save-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountNo,
          storeName,
          phone: phone.trim(),
          orderEmail: orderEmail.trim(),
          note: note.trim(),
          cart: [],
          catalogQtyMap: {},
          deviceId: deviceIdRef.current || getOrCreateOrderDeviceId(),
          deviceQtyMap: {},
          allowClear: true,
        }),
      });
    } catch {}

    try {
      await fetch("/api/delete-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountNo }),
      });
    } catch {}

    // Do not auto-focus SKU input; prevents page from jumping.
  };

  const getCurrentSubmitItems = () => {
    return attachSellUnits(
      attachNdhPrices(expandOrderSubmitLines(qtyMaps), ndhItems),
      catalogUnitMap,
      (sku) => getCatalogItemBySku(sku) || {}
    );
  };

  const unavailableSubmitItems = useMemo(
    () => getUnavailableSubmitLines(expandOrderSubmitLines(qtyMaps)),
    // catalogVersion refreshes after catalog reload / submit so status changes are picked up
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qtyMaps, catalogVersion]
  );

  const removeUnavailableFromOrder = () => {
    const unavailable = getUnavailableSubmitLines(getCurrentSubmitItems());
    for (const item of unavailable) {
      removeSkuFromOrder(item.sku, item.nhItems, item.ndh, item.expiryDate);
    }
    return unavailable;
  };

  const downloadCsv = () => {
    const items = getCurrentSubmitItems();
    if (items.length === 0) {
      alert(t.noItems);
      return;
    }

    const csv = buildOrderDownloadCsv(items);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);

    const now = new Date();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    const filename = `${accountNo || "orders"}_orders_${mm}${dd}.csv`;

    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleUploadCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      if (lines.length === 0) {
        alert(t.csvEmpty);
        return;
      }

      let startIndex = 0;
      const firstLine = lines[0].replace(/\s/g, "").toUpperCase();
      if (
        firstLine === "SKU,QTY" ||
        firstLine === "SKU,QUANTITY" ||
        firstLine.startsWith("SKU,QTY,") ||
        firstLine.startsWith("SKU,QUANTITY,")
      ) {
        startIndex = 1;
      }

      const parsed: CartItem[] = [];
      const parsedMap: Record<string, string> = {};
      const parsedUnits: Record<string, string> = {};

      for (let i = startIndex; i < lines.length; i++) {
        const parts = lines[i].split(",");
        if (parts.length < 2) continue;

        const sku = (parts[0] || "").trim().toUpperCase();
        const qty = (parts[1] || "").trim().toUpperCase();
        const um = (parts[2] || "").trim().toUpperCase();
        if (!sku || !qty) continue;

        parsed.push({ sku, qty, um: isSellUnit(um) ? um : undefined });
        if (Number(qty) > 0) parsedMap[sku] = String(Number(qty));
        if (isSellUnit(um)) parsedUnits[sku] = um;
      }

      if (parsed.length === 0) {
        alert(t.noValidRows);
        return;
      }

      syncDeviceContributionsForCatalogMap(parsedMap, { replace: true });
      setCatalogQtyMap(parsedMap);
      setCatalogUnitMap(parsedUnits);
      setClearanceQtyMap({});
      setNdhQtyMap({});
      setCart(buildCartDisplayItems({ catalog: parsedMap, clearance: {}, ndh: {} }));
      showTransientToast(`${parsed.length} ${t.items} loaded.`);
    } catch (error: any) {
      alert(error?.message || "Failed to read CSV.");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const logout = () => {
    clearCustomerSession();
    router.replace("/");
  };

  const openReview = () => {
    const items = getCurrentSubmitItems();

    if (items.length === 0) {
      alert(t.addAtLeast);
      return;
    }

    // Open review even if some SKUs are discontinued — the modal lists them and
    // offers remove / remove-and-submit so the customer can finish the order.
    setShowReview(true);
  };

  const submitOrder = async (itemsOverride?: CartItem[]) => {
    if (submitLockRef.current || submitting) return;

    const items = itemsOverride ?? getCurrentSubmitItems();

    if (items.length === 0) {
      alert(t.addAtLeast);
      return;
    }

    const unavailable = getUnavailableSubmitLines(items);
    if (unavailable.length > 0) {
      const detail = unavailable
        .map((item) => formatOrderNotAvailableMessage(item.sku, item.status, t))
        .join("\n");
      setSubmitMsg(`${t.unavailableInCartTitle}\n${detail}`);
      setShowReview(true);
      return;
    }

    const emailToSend = resolveCustomerOrderEmail(orderEmail);
    if (!isValidOrderEmail(emailToSend)) {
      alert(t.orderEmailInvalid);
      setShowCustomerInfo(true);
      return;
    }

    const ref = generateOrderRef(accountNo);

    submitLockRef.current = true;
    setSubmitting(true);
    setSubmitMsg("");

    try {
      const res = await fetch("/api/send-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountNo,
          storeName,
          phone: phone.trim(),
          orderEmail: emailToSend,
          note: note.trim(),
          orderRef: ref,
          items,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (Array.isArray(data?.unavailableItems) && data.unavailableItems.length > 0) {
          const detail = data.unavailableItems
            .map((item: { sku?: string; status?: string }) =>
              formatOrderNotAvailableMessage(String(item?.sku || ""), item?.status, t)
            )
            .join("\n");
          throw new Error(`${t.unavailableInCartTitle}\n${detail}`);
        }
        throw new Error(data?.error || t.failedSubmit);
      }

      setSubmitMsg(`${t.orderSuccess} ${t.ref}: ${ref}`);
      setLastSubmittedRef(ref);
      setLastSubmittedItems(items);
      setShowReview(false);
      setCart([]);
      setCatalogQtyMap({});
      setClearanceQtyMap({});
      setNdhQtyMap({});
      setSkuInput("");
      setQtyInput("");
      setSelectedItem(null);
      setNote("");
      deviceQtyMapRef.current = {};
      cloudDraftRef.current = null;
      cartDirtyRef.current = false;
      lastCloudUpdatedAtRef.current = "";
      localStorage.removeItem(`draft_${accountNo}`);

      await fetch("/api/delete-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountNo }),
      });

      await loadRecentAndHistory(accountNo);
      setCatalogVersion((v) => v + 1);

      setTimeout(() => {
        submitLockRef.current = false;
      }, 5000);
    } catch (error: any) {
      submitLockRef.current = false;
      setSubmitMsg(error?.message || t.failedSubmit);
    } finally {
      setSubmitting(false);
    }
  };

  const removeUnavailableAndSubmit = () => {
    const current = getCurrentSubmitItems();
    const unavailable = getUnavailableSubmitLines(current);
    if (unavailable.length === 0) {
      void submitOrder(current);
      return;
    }

    const unavailableKey = new Set(unavailable.map((item) => cartLinePoolKey(item)));
    const remaining = current.filter((item) => !unavailableKey.has(cartLinePoolKey(item)));

    for (const item of unavailable) {
      removeSkuFromOrder(item.sku, item.nhItems, item.ndh, item.expiryDate);
    }

    showTransientToast(t.unavailableRemoved.replace("{count}", String(unavailable.length)));

    if (remaining.length === 0) {
      setSubmitMsg(t.addAtLeast);
      return;
    }

    void submitOrder(remaining);
  };

  const renderProductMeta = (item: CatalogItem) => (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: 5, overflow: "visible" }}>
      {item.size ? <span style={{ fontSize: 10, color: "#6b7280" }}>{t.size}: {item.size}</span> : null}
      {item.palletSize ? <span style={{ fontSize: 10, color: "#6b7280" }}>{t.pallet}: {item.palletSize}</span> : null}
      {item.limitedQty ? <span style={limitedBadgeStyle}>{t.limited}: {item.limitedQty}</span> : null}
      {getDisplayStatus(item.status) ? <span style={{ padding: "2px 7px", borderRadius: 999, fontSize: 10, fontWeight: 700, ...getStatusBadgeStyle(item.status) }}>{getDisplayStatus(item.status)}</span> : null}
    </div>
  );

  const stickyModeLabel =
    mode === "catalog"
      ? t.catalogMode
      : mode === "promotion"
        ? t.promotionMode
        : mode === "clearance"
          ? t.clearanceMode
          : mode === "ndh"
            ? t.ndhMode
            : mode === "newItems"
            ? t.newItemsMode
            : mode === "seasonal"
              ? t.seasonalMode
              : t.searchMode;

  const shopListSearchActive =
    mode === "catalog" || mode === "promotion" || mode === "ndh" || mode === "newItems";

  const shopSearchQtyTarget = () => {
    if (mode === "ndh") return resolveListSearchTargetItem(catalogSearch, visibleNdhItems);
    if (mode === "promotion") return resolveListSearchTargetItem(catalogSearch, visiblePromotionItems);
    if (mode === "newItems") return resolveListSearchTargetItem(catalogSearch, newItemCatalogItems);
    return resolveCatalogFilterTargetItem(catalogSearch, orderableCatalogItems);
  };

  const renderSearchClear = (value: string, onClear: () => void) =>
    value ? (
      <button
        type="button"
        className="order-search-clear"
        aria-label={t.clearSearch}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onClear}
      >
        <svg viewBox="0 0 24 24" width="14" height="14" focusable="false" aria-hidden>
          <path
            d="M6 6l12 12M18 6L6 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
      </button>
    ) : null;

  const renderCatalogSearchRow = (className = "", options?: { filters?: boolean }) => (
    <div className={`order-sticky-search-row${className ? ` ${className}` : ""}`}>
      <div className={`order-sticky-search-field${catalogSearch ? " has-clear" : ""}`}>
        <input
          value={catalogSearch}
          onChange={(e) => setCatalogSearch(e.target.value)}
          onKeyDown={(e) => {
            handleSearchQtyKeyDown(e, shopSearchQtyTarget(), mode === "ndh" ? "ndh" : "normal");
          }}
          placeholder={t.catalogSearch}
          className="order-sticky-search-input"
          aria-label={t.catalogSearch}
        />
        {renderSearchClear(catalogSearch, () => setCatalogSearch(""))}
      </div>
      {options?.filters === false ? null : (
      <button
        type="button"
        onClick={() => {
          if (!stickyPanelOpen) {
            setStickyPanelOpen(true);
            setCatalogFiltersOpen(true);
            return;
          }
          setCatalogFiltersOpen((prev) => !prev);
        }}
        style={categoryButtonStyle(catalogFiltersOpen || activeCatalogFilterCount > 0)}
      >
        {catalogFiltersOpen ? t.hideFilters : t.showFilters}
        {activeCatalogFilterCount > 0 ? ` (${activeCatalogFilterCount})` : ""}
      </button>
      )}
    </div>
  );

  const renderUpcToggle = (className = "") => (
    <button
      type="button"
      onClick={toggleShowUpc}
      className={className || undefined}
      style={categoryButtonStyle(showUpc)}
    >
      {showUpc ? t.hideUpc : t.showUpc}
    </button>
  );

  const renderCatalogScopeChips = (className = "") => (
    <div className={`order-sticky-catalog-chips${className ? ` ${className}` : ""}`}>
      <button
        type="button"
        onClick={() => setCatalogShowRecommendedOnly((prev) => !prev)}
        style={categoryButtonStyle(catalogShowRecommendedOnly)}
      >
        {t.recommended} ({recommendedItemCount})
      </button>
      <button
        type="button"
        onClick={() => setCatalogShowFavoritesOnly((prev) => !prev)}
        style={categoryButtonStyle(catalogShowFavoritesOnly)}
      >
        {t.favoritesOnly} ({favoriteItemCount})
      </button>
      {renderUpcToggle()}
      <button
        type="button"
        onClick={() => setCatalogShowSelectedOnly((prev) => !prev)}
        style={categoryButtonStyle(catalogShowSelectedOnly)}
      >
        {t.selectedOnly} ({cartItemCount})
      </button>
      <button
        type="button"
        onClick={() => setShowAvailableOnly((prev) => !prev)}
        style={categoryButtonStyle(showAvailableOnly)}
      >
        {t.availableOnly}
      </button>
    </div>
  );

  const setSellUnitForSku = useCallback((sku: string, unit: SellUnit) => {
    const clean = sku.toUpperCase();
    setCatalogUnitMap((prev) => ({ ...prev, [clean]: unit }));
    lastLocalEditAtRef.current = Date.now();
    cartDirtyRef.current = true;
  }, []);

  const unitCardPropsForSku = useCallback(
    (sku: string) => {
      const clean = sku.toUpperCase();
      const item = getCatalogItemBySku(clean);
      const mode = resolveOrderUnitsMode(item);
      const pack = parseBoxesPerCase(item?.size, item?.boxesPerCase);
      const dualInner = dualInnerSellUnit(mode);
      const dual = pack >= 2 && isPackChoiceMode(mode);
      return {
        sellUnit: dual ? dualInner : resolveSellUnit(item, catalogUnitMap[clean]),
        allowUnitChoice: mode === "both" && !dual,
        onSellUnitChange: setSellUnitForSku,
        unitCaseLabel: t.unitCase,
        unitBoxLabel: t.unitBox,
        unitEachLabel: t.unitEach,
        unitBagLabel: t.unitBag,
        boxesPerCase: dual ? pack : 0,
        showCaseBoxSteppers: dual,
        canEditBoxesPerCase: showAdminEditLinks && isPackChoiceMode(mode),
        onBoxesPerCaseChange: showAdminEditLinks ? handleAdminBoxesPerCaseChange : undefined,
        boxesPerCaseLabel: mode === "ea" ? t.eachPerCase : t.boxesPerCase,
      };
    },
    [
      catalogUnitMap,
      catalogVersion,
      handleAdminBoxesPerCaseChange,
      setSellUnitForSku,
      showAdminEditLinks,
      t.boxesPerCase,
      t.eachPerCase,
      t.unitBag,
      t.unitBox,
      t.unitCase,
      t.unitEach,
    ]
  );

  const favoriteCardProps = useCallback((sku: string) => {
    const cleanSku = sku.toUpperCase();
    const isFavorite = favoriteSkuSet.has(cleanSku);
    const latest = getLatestSkuOrderHistoryEntry(skuOrderHistoryIndex.get(cleanSku));
    return {
      favorite: isFavorite,
      favoriteLabel: isFavorite ? t.removeFavorite : t.addFavorite,
      onToggleFavorite: toggleFavorite,
      lastOrderedLabel: latest ? t.historyLink : undefined,
      onOpenHistory: openSkuHistory,
      showUpc,
      invoicePrice: invoicePriceLabelForSku(cleanSku),
      reserveInvoicePrice: invoicePricingEnabled,
    };
  }, [
    favoriteSkuSet,
    invoicePriceLabelForSku,
    invoicePricingEnabled,
    openSkuHistory,
    showUpc,
    skuOrderHistoryIndex,
    t.addFavorite,
    t.historyLink,
    t.removeFavorite,
    toggleFavorite,
  ]);

  const adminCardProps = {
    showAdminEdit: showAdminEditLinks,
    onAdminCategoryChange: showAdminEditLinks ? handleAdminCategoryChange : undefined,
    adminCategoryLabel: t.category,
    adminCategoryAutoLabel: t.adminCategoryAuto,
  };

  const renderAdminBar = () => {
    if (!showAdminEditLinks && !adminUnlockOpen) return null;
    return (
      <OrderAdminBar
        t={t}
        loggedIn={showAdminEditLinks}
        password={adminPasswordInput}
        onPasswordChange={(value) => {
          setAdminPasswordInput(value);
          if (adminLoginError) setAdminLoginError("");
        }}
        remember={adminRemember}
        onRememberChange={setAdminRemember}
        loading={adminLoginLoading}
        error={adminLoginError}
        onLogin={() => {
          void loginAdminOnOrder();
        }}
        onLogout={logoutAdminOnOrder}
      />
    );
  };

  const renderModeTabs = () => (
    <div className="order-mode-tabs" role="tablist" aria-label="Order mode">
      <button
        type="button"
        role="tab"
        aria-selected={mode === "catalog"}
        onClick={() => changeMode("catalog")}
        className={`order-mode-tab order-mode-tab--catalog${mode === "catalog" ? " is-active" : ""}`}
        style={modeButtonStyle(mode === "catalog")}
      >
        {t.catalogMode}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "promotion"}
        onClick={() => changeMode("promotion")}
        className={`order-mode-tab order-mode-tab--promo${mode === "promotion" ? " is-active" : ""}`}
        style={promoModeButtonStyle(mode === "promotion")}
      >
        {t.promotionMode}
        {promotionItems.length > 0 ? ` (${promotionItems.length})` : ""}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "ndh"}
        onClick={() => changeMode("ndh")}
        className={`order-mode-tab order-mode-tab--ndh${mode === "ndh" ? " is-active" : ""}`}
        style={ndhModeButtonStyle(mode === "ndh")}
      >
        {t.ndhMode}
        {ndhItems.length > 0 ? ` (${ndhItems.length})` : ""}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "newItems"}
        onClick={() => changeMode("newItems")}
        className={`order-mode-tab order-mode-tab--new${mode === "newItems" ? " is-active" : ""}`}
        style={newItemsModeButtonStyle(mode === "newItems")}
      >
        {t.newItemsMode}
        {newItemCount > 0 ? ` (${newItemCount})` : ""}
      </button>
      {SEASONAL_TAB_ENABLED ? (
      <button
        type="button"
        role="tab"
        aria-selected={mode === "seasonal"}
        onClick={() => changeMode("seasonal")}
        className={`order-mode-tab order-mode-tab--seasonal${mode === "seasonal" ? " is-active" : ""}`}
        style={seasonalModeButtonStyle(mode === "seasonal")}
      >
        {t.seasonalMode}
        {seasonalCount > 0 ? ` (${seasonalCount})` : ""}
      </button>
      ) : null}
      {QUICK_ORDER_ENABLED ? (
        <button
          type="button"
          role="tab"
          aria-selected={mode === "search"}
          onClick={() => changeMode("search")}
          className="order-mode-tab"
          style={modeButtonStyle(mode === "search")}
        >
          {t.searchMode}
        </button>
      ) : null}
    </div>
  );

  const renderMobileModeTags = () => (
    <div className="order-shop-mode-tags" role="tablist" aria-label="Order mode">
      <button
        type="button"
        role="tab"
        aria-selected={mode === "catalog"}
        onClick={() => changeMode("catalog")}
        className={`order-shop-tag order-shop-tag--catalog${mode === "catalog" ? " is-active" : ""}`}
      >
        {t.catalogMode}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "promotion"}
        onClick={() => changeMode("promotion")}
        className={`order-shop-tag order-shop-tag--promo${mode === "promotion" ? " is-active" : ""}`}
      >
        {t.promotionMode}
        {promotionItems.length > 0 ? ` (${promotionItems.length})` : ""}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "ndh"}
        onClick={() => changeMode("ndh")}
        className={`order-shop-tag order-shop-tag--ndh${mode === "ndh" ? " is-active" : ""}`}
      >
        {t.ndhMode}
        {ndhItems.length > 0 ? ` (${ndhItems.length})` : ""}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "newItems"}
        onClick={() => changeMode("newItems")}
        className={`order-shop-tag order-shop-tag--new${mode === "newItems" ? " is-active" : ""}`}
      >
        {t.newItemsMode}
        {newItemCount > 0 ? ` (${newItemCount})` : ""}
      </button>
      {SEASONAL_TAB_ENABLED ? (
      <button
        type="button"
        role="tab"
        aria-selected={mode === "seasonal"}
        onClick={() => changeMode("seasonal")}
        className={`order-shop-tag order-shop-tag--seasonal${mode === "seasonal" ? " is-active" : ""}`}
      >
        {t.seasonalMode}
        {seasonalCount > 0 ? ` (${seasonalCount})` : ""}
      </button>
      ) : null}
      {QUICK_ORDER_ENABLED ? (
        <button
          type="button"
          role="tab"
          aria-selected={mode === "search"}
          onClick={() => changeMode("search")}
          className={`order-shop-tag order-shop-tag--quick${mode === "search" ? " is-active" : ""}`}
        >
          {t.searchMode}
        </button>
      ) : null}
    </div>
  );

  const renderMobileShopHeader = () => (
    <div className={`order-shop-header${stickyPanelOpen ? "" : " is-collapsed"}`}>
      <div className="order-shop-header-top">
        <div className="order-shop-store" onClick={tapAdminUnlock}>
          <span className="order-shop-store-name">{storeName}</span>
          <span className="order-shop-store-id">{accountNo}</span>
        </div>
        {!stickyPanelOpen ? (
          <button
            type="button"
            className="order-shop-chrome-toggle"
            onClick={() => setStickyPanelOpen(true)}
            aria-expanded={false}
            aria-label={t.show}
          >
            {t.show}
          </button>
        ) : null}
        {stickyPanelOpen ? (
        <div className="order-shop-header-actions">
          <div className="order-shop-lang" role="group" aria-label="Language">
            {(["en", "zh", "ko", "vi"] as Lang[]).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => changeLang(item)}
                className={`order-shop-lang-btn${lang === item ? " is-active" : ""}`}
              >
                {ORDER_LANG_LABELS[item]}
              </button>
            ))}
          </div>
          {orderHistory.length > 0 ? (
            <button
              type="button"
              className="order-shop-icon-btn"
              onClick={() => setShowPastOrders(true)}
              aria-label={`${t.history} (${orderHistory.length})`}
            >
              <span aria-hidden>📋</span>
              <span className="order-shop-icon-badge">{orderHistory.length}</span>
            </button>
          ) : null}
          <button type="button" onClick={logout} className="order-shop-icon-btn order-shop-icon-btn--text">
            {t.logout}
          </button>
        </div>
        ) : null}
      </div>
      {stickyPanelOpen ? (
      <>
      <button
        type="button"
        className="order-shop-chrome-toggle order-shop-chrome-toggle--below-title"
        onClick={() => setStickyPanelOpen(false)}
        aria-expanded={true}
        aria-label={t.hide}
      >
        {t.hide}
      </button>
      {renderAdminBar()}

      {renderMobileModeTags()}
      </>
      ) : null}

      {shopListSearchActive ? (
        <div className="order-shop-search-row">
          <label className="order-shop-search-field">
            <span className="order-shop-search-icon" aria-hidden>
              <svg viewBox="0 0 24 24" width="18" height="18" focusable="false">
                <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2.2" />
                <path d="M20 20l-3.5-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
            </span>
            <input
              value={catalogSearch}
              onChange={(e) => setCatalogSearch(e.target.value)}
              onKeyDown={(e) => {
                handleSearchQtyKeyDown(e, shopSearchQtyTarget(), mode === "ndh" ? "ndh" : "normal");
              }}
              placeholder={t.catalogSearch}
              className="order-shop-search-input"
              aria-label={t.catalogSearch}
            />
            {renderSearchClear(catalogSearch, () => setCatalogSearch(""))}
          </label>
          {renderMobileScanButton()}
          {mode === "catalog" ? (
          <button
            type="button"
            className={`order-shop-filter-btn${catalogFiltersOpen || activeCatalogFilterCount > 0 ? " is-active" : ""}`}
            onClick={() => {
              if (!stickyPanelOpen) {
                setStickyPanelOpen(true);
                setCatalogFiltersOpen(true);
                return;
              }
              setCatalogFiltersOpen((prev) => !prev);
            }}
            aria-label={catalogFiltersOpen ? t.hideFilters : t.showFilters}
            aria-pressed={catalogFiltersOpen}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" focusable="false" aria-hidden>
              <path
                d="M4 7h16M7 12h10M10 17h4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
            </svg>
            {activeCatalogFilterCount > 0 ? (
              <span className="order-shop-filter-badge">{activeCatalogFilterCount}</span>
            ) : null}
          </button>
          ) : null}
        </div>
      ) : null}

      {stickyPanelOpen ? (
      <>
      {renderCatalogCategoryRow()}

      {mode === "search" ? (
        <div className="order-shop-search-row order-shop-quick-composer">
          <label className="order-shop-search-field">
            <span className="order-shop-search-icon" aria-hidden>
              <svg viewBox="0 0 24 24" width="18" height="18" focusable="false">
                <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2.2" />
                <path d="M20 20l-3.5-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
            </span>
            <input
              ref={skuInputRef}
              value={skuInput}
              onChange={(e) => setSkuInput(e.target.value.toUpperCase())}
              onKeyDown={(e) => {
                if (
                  handleSearchQtyKeyDown(
                    e,
                    resolveQuickSearchTargetItem(skuInput, {
                      selected: selectedItem,
                      matched: matchedItems,
                    })
                  )
                ) {
                  return;
                }
                if (e.key === "Enter") {
                  e.preventDefault();
                  addItem();
                  return;
                }
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  cycleQuickOrderMatch(1);
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  cycleQuickOrderMatch(-1);
                }
              }}
              placeholder={t.searchPlaceholder}
              autoCapitalize="characters"
              className="order-shop-search-input"
              aria-label={t.skuItem}
            />
            {renderSearchClear(skuInput, () => setSkuInput(""))}
          </label>
          {renderMobileScanButton()}
          <input
            value={qtyInput}
            onChange={(e) => setQtyInput(e.target.value.replace(/[^0-9]/g, ""))}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addItem();
              }
            }}
            placeholder="1"
            inputMode="numeric"
            className="order-shop-qty-input order-shop-qty-input--inline"
            aria-label={t.qty}
          />
          <button type="button" className="order-shop-add-btn order-shop-add-btn--inline" onClick={addItem}>
            +
          </button>
        </div>
      ) : null}

      {mode === "search" && !normalizedSkuInput ? (
        <OrderQuickPicksStrip
          lang={lang}
          compact
          recentItems={recentItems}
          frequentItems={frequentCatalogItems}
          catalogQtyMap={catalogQtyMap}
          onAddSkuToCart={addSkuFromSearch}
          onAdjustQty={adjustCatalogQty}
        />
      ) : null}
      </>
      ) : null}
    </div>
  );

  const showCatalogSearch = shopListSearchActive && !isMobileViewport;
  const accountLabel = [accountNo, storeName].filter(Boolean).join(" · ");
  const collapseDesktopChrome = !isMobileViewport && !stickyPanelOpen;

  const renderCatalogCategoryRow = () =>
    mode === "catalog" ? (
      <div className="order-catalog-cat-row" role="group" aria-label={t.category}>
        {categoryOptions.map((cat) => {
          const active = cat === "ALL" ? categoryAllActive : categoryFilters.includes(cat);
          return (
            <button
              key={cat}
              type="button"
              className={`order-catalog-cat-chip${active ? " is-active" : ""}`}
              onClick={() => toggleCategoryFilter(cat)}
              aria-pressed={active}
            >
              {cat}
            </button>
          );
        })}
        {activeCatalogFilterCount > 0 || catalogSearch.trim() ? (
          <button type="button" className="order-catalog-cat-chip order-catalog-cat-chip--clear" onClick={clearCatalogFilters}>
            {t.clearFilters}
          </button>
        ) : null}
      </div>
    ) : null;

  const renderCatalogFiltersPanel = () =>
    catalogFiltersOpen && mode === "catalog" ? (
      <div className="order-sticky-filters">
        {renderCatalogScopeChips("order-sticky-catalog-chips--in-filters")}
        <div className="order-sticky-catalog-meta order-sticky-catalog-meta--in-filters">
          {t.selected}: {cartItemCount} · {t.showing} {orderableCatalogItems.length} {t.catalogCount}
        </div>
        {(brandSplit.topBrands.length > 0 || brandSplit.moreBrands.length > 0) ? (
          <div style={filterBlockStyle}>
            <div style={filterLabelStyle}>{t.brand}</div>
            <div style={categoryBarStyle}>
              <button
                type="button"
                onClick={() => {
                  setBrandFilter("ALL");
                  if (isMobileViewport) setCatalogFiltersOpen(false);
                }}
                style={categoryButtonStyle(brandFilter === "ALL")}
              >
                {t.allBrands}
              </button>
              {brandSplit.topBrands.slice(0, 8).map((brand) => (
                <button
                  key={brand}
                  type="button"
                  onClick={() => {
                    setBrandFilter(brand);
                    if (isMobileViewport) setCatalogFiltersOpen(false);
                  }}
                  style={categoryButtonStyle(brandFilter === brand)}
                >
                  {formatBrandLabel(brand)}
                </button>
              ))}
              {brandSplit.moreBrands.length > 0 ? (
                <select
                  aria-label={t.moreBrandsPick}
                  value={brandFilter !== "ALL" && brandSplit.moreBrands.includes(brandFilter) ? brandFilter : ""}
                  onChange={(e) => {
                    setBrandFilter(e.target.value ? e.target.value : "ALL");
                    if (isMobileViewport) setCatalogFiltersOpen(false);
                  }}
                  style={brandSelectStyle}
                >
                  <option value="">{t.moreBrandsPick}</option>
                  {brandSplit.moreBrands.map((brand) => (
                    <option key={brand} value={brand}>
                      {formatBrandLabel(brand)}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    ) : null;

  if (!ready) return null;

  const renderStickyPanelToggle = (inline = false) => (
    <button
      type="button"
      className={`order-sticky-panel-toggle${inline ? " order-sticky-panel-toggle--inline" : ""}`}
      onClick={() => setStickyPanelOpen((open) => !open)}
      aria-expanded={stickyPanelOpen}
      aria-label={stickyPanelOpen ? t.hide : t.show}
    >
      <span className="order-sticky-panel-toggle-label">{stickyPanelOpen ? t.hide : t.show}</span>
      <span className="order-sticky-panel-toggle-icon" aria-hidden>
        {stickyPanelOpen ? (
          <svg viewBox="0 0 20 12" width="20" height="12" focusable="false">
            <path d="M3 9.5 10 3.5 17 9.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M3 5.5 10 1 17 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          <svg viewBox="0 0 20 12" width="20" height="12" focusable="false">
            <path d="M3 2.5 10 8.5 17 2.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M3 6.5 10 11 17 6.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
    </button>
  );

  return (
    <main ref={mainRef} className={`order-page${fullscreen ? " is-fullscreen" : ""}${isMobileViewport ? " order-page--mobile-shop" : ""}`}>
      <div className="order-container">
        {!collapseDesktopChrome ? (
        <section style={cardStyle} className="order-top-card order-compact-card">
          <div className="order-header-bar">
            <div className="order-header-main">
              <div className="order-top-title-line" onClick={tapAdminUnlock}>
                <span className="order-top-title">{t.title}</span>
                <span className="order-top-meta">
                  {accountNo} · {storeName}
                </span>
              </div>
            </div>
            <div className="order-lang-inline" role="group" aria-label="Language">
              {(["en", "zh", "ko", "vi"] as Lang[]).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => changeLang(item)}
                  className={`order-lang-btn${lang === item ? " is-active" : ""}`}
                >
                  {ORDER_LANG_LABELS[item]}
                </button>
              ))}
            </div>
            <button
              type="button"
              className={`order-header-link order-fullscreen-toggle${fullscreen ? " is-open" : ""}`}
              onClick={toggleFullscreen}
              aria-pressed={fullscreen}
            >
              {fullscreen ? t.exitFullscreen : t.enterFullscreen}
            </button>
            <button
              type="button"
              className={`order-header-link${showCustomerInfo ? " is-open" : ""}`}
              onClick={() => setShowCustomerInfo((prev) => !prev)}
            >
              {t.customerInfo}
            </button>
            {renderStickyPanelToggle(true)}
            <button type="button" onClick={logout} className="order-header-logout" style={smallButtonStyle}>
              {t.logout}
            </button>
          </div>
          {renderAdminBar()}
          {showCustomerInfo ? (
            <div className="order-customer-fields">
              <OrderInput fullWidth label={t.phone} value={phone} onChange={setPhone} placeholder="" />
              <OrderInput fullWidth label={t.note} value={note} onChange={setNote} placeholder="" />
            </div>
          ) : null}
        </section>
        ) : null}

        <div className="order-sticky-bar">
          <div className={`order-sticky-bar-inner${collapseDesktopChrome ? " is-collapsed" : ""}`}>
            {collapseDesktopChrome ? (
              <>
              <div className="order-chrome-collapsed">
                <button
                  type="button"
                  className="order-chrome-collapsed-name"
                  onClick={tapAdminUnlock}
                >
                  {accountLabel || t.accountNo}
                </button>
                {fullscreen ? (
                  <button type="button" className="order-fullscreen-exit" onClick={toggleFullscreen}>
                    {t.exitFullscreen}
                  </button>
                ) : null}
                {renderStickyPanelToggle(true)}
              </div>
              {showCatalogSearch ? renderCatalogSearchRow("", { filters: mode === "catalog" }) : null}
              </>
            ) : (
            <>
            {fullscreen ? (
              <div className="order-fullscreen-toolbar">
                <span className="order-fullscreen-meta">
                  {accountNo} · {storeName}
                </span>
                <button type="button" className="order-fullscreen-exit" onClick={toggleFullscreen}>
                  {t.exitFullscreen}
                </button>
              </div>
            ) : null}
            {isMobileViewport && !fullscreen ? (
              <>
                {renderMobileShopHeader()}
                {stickyPanelOpen ? renderCatalogFiltersPanel() : null}
              </>
            ) : (
              <>
            {renderModeTabs()}

            {mode === "catalog" ? (
              <div className="order-catalog-toolbar">
                {showCatalogSearch ? renderCatalogSearchRow() : null}
                {renderCatalogCategoryRow()}
              </div>
            ) : showCatalogSearch ? (
              renderCatalogSearchRow("", { filters: false })
            ) : null}
            {renderCatalogFiltersPanel()}

            {stickyPanelOpen ? (
              <>
                {!isMobileViewport && orderHistory.length > 0 ? (
                  <button
                    type="button"
                    className="order-past-orders-chip order-past-orders-chip--compact"
                    onClick={() => setShowPastOrders(true)}
                    aria-label={`${t.history} (${orderHistory.length})`}
                  >
                    <span className="order-past-orders-chip-icon" aria-hidden>
                      📋
                    </span>
                    <span className="order-past-orders-chip-text">
                      <strong>{t.history}</strong>
                      <span className="order-past-orders-chip-hint">{t.historyChipHint}</span>
                    </span>
                    <span className="order-past-orders-chip-count">{orderHistory.length}</span>
                  </button>
                ) : null}

                {mode === "catalog" ? (
                  <>
                    {!isMobileViewport ? (
                      <div className="order-sticky-catalog-footer">
                        <div className="order-sticky-catalog-meta">
                          {t.selected}: {cartItemCount} · {t.showing} {orderableCatalogItems.length} {t.catalogCount}
                          {activeCatalogFilterCount > 0
                            ? ` · ${t.showFilters} ${activeCatalogFilterCount}`
                            : ""}
                        </div>
                        {renderStickyPanelToggle(true)}
                      </div>
                    ) : null}
                  </>
                ) : null}

                {mode === "search" && !isMobileViewport ? (
                  <>
                    <div className="order-sticky-search-row is-single">
                      <div className={`order-sticky-search-field${skuInput ? " has-clear" : ""}`}>
                        <input
                          ref={skuInputRef}
                          value={skuInput}
                          onChange={(e) => setSkuInput(e.target.value.toUpperCase())}
                          onKeyDown={(e) => {
                            if (
                              handleSearchQtyKeyDown(
                                e,
                                resolveQuickSearchTargetItem(skuInput, {
                                  selected: selectedItem,
                                  matched: matchedItems,
                                })
                              )
                            ) {
                              return;
                            }
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addItem();
                              return;
                            }
                            if (e.key === "ArrowDown") {
                              e.preventDefault();
                              cycleQuickOrderMatch(1);
                              return;
                            }
                            if (e.key === "ArrowUp") {
                              e.preventDefault();
                              cycleQuickOrderMatch(-1);
                            }
                          }}
                          placeholder={t.searchPlaceholder}
                          autoCapitalize="characters"
                          className="order-sticky-search-input"
                          aria-label={t.skuItem}
                        />
                        {renderSearchClear(skuInput, () => setSkuInput(""))}
                      </div>
                    </div>
                    <div className="order-sticky-search-row order-sticky-search-composer">
                      <input
                        value={qtyInput}
                        onChange={(e) => setQtyInput(e.target.value.replace(/[^0-9]/g, ""))}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addItem();
                          }
                        }}
                        placeholder="1"
                        inputMode="numeric"
                        className="order-sticky-search-qty"
                        aria-label={t.qty}
                      />
                      <button type="button" className="order-sticky-search-add" onClick={addItem}>
                        {t.addItem}
                      </button>
                    </div>
                  </>
                ) : null}

                {mode !== "catalog" && !isMobileViewport ? (
                  <div className="order-sticky-panel-footer order-sticky-panel-footer--end">
                    {renderStickyPanelToggle(true)}
                  </div>
                ) : null}
              </>
            ) : (
              !isMobileViewport ? <div className="order-sticky-panel-collapsed">{stickyModeLabel}</div> : null
            )}

            {!stickyPanelOpen && !isMobileViewport ? renderStickyPanelToggle() : null}
              </>
            )}
            </>
            )}
          </div>
        </div>

        {mode === "search" && (!isMobileViewport || normalizedSkuInput) ? (
          <OrderQuickOrderPanel
            lang={lang}
            compact={isMobileViewport}
            hideQuickPicks={isMobileViewport}
            normalizedQuery={normalizedSkuInput}
            matchedItems={matchedItems}
            selectedItem={selectedItem}
            onSelectItem={(item) => {
              setSelectedItem(item);
              setSkuInput(item.sku || "");
            }}
            catalogQtyMap={catalogQtyMap}
            recentItems={recentItems}
            frequentItems={frequentCatalogItems}
            showAvailableOnly={showAvailableOnly}
            onShowAvailableOnlyChange={setShowAvailableOnly}
            invoicePriceLabelForSku={invoicePriceLabelForSku}
            onApplyQuickQty={applyQuickQtyToSelected}
            onAdjustQty={adjustCatalogQty}
            onUpdateQty={updateCatalogQty}
            onAddSkuToCart={addSkuFromSearch}
          />
        ) : mode === "newItems" ? (
          <section className="order-shop-card">
            {newItemCount === 0 ? (
              <div style={{ ...emptyStyle, border: "1px solid #fdba74", background: "#fff7ed", color: "#c2410c" }}>{t.noNewItems}</div>
            ) : newItemCatalogItems.length === 0 ? (
              <div style={emptyStyle}>{t.noMatches}</div>
            ) : (
              <div className="order-promo-grid order-new-items-grid">
                {newItemCatalogItems.map((item) => {
                  const sku = item.sku?.toUpperCase() || "";
                  const qty = catalogQtyMap[sku] || "";
                  return (
                    <CatalogQtyCard
                      key={item.sku}
                      item={item}
                      qty={qty}
                      palletLabel={t.pallet}
                      justAddedLabel={t.justAdded}
                      inCartLabel={t.inCart}
                      promoBadgeLabel={t.newItems}
                      editLabel={t.editProduct}
                      {...adminCardProps}
                      showNewItemListPrice
                      showNewProductBadge
                      showPublishedDate
                      publishedDateLabel={t.publishedDate}
                      showComingDate
                      comingDateLabel={t.comingDate}
                      listPriceLabel={t.listPrice}
                      lang={lang}
                      disabled={!isOrderableItem(item)}
                      unavailableNote={
                        !isOrderableItem(item)
                          ? formatOrderNotAvailableMessage(item.sku || "", item.status, t)
                          : undefined
                      }
                      onAdjust={adjustCatalogQty}
                      onUpdateQty={updateCatalogQty}
                      {...favoriteCardProps(sku)}
                      {...unitCardPropsForSku(sku)}
                    />
                  );
                })}
              </div>
            )}
          </section>
        ) : mode === "seasonal" ? (
          <section className="order-shop-card">
            {seasonalLoading ? (
              <div style={{ ...emptyStyle, border: "1px solid #fcd34d", background: "#fffbeb", color: "#b45309" }}>
                {t.loadingSeasonal}
              </div>
            ) : seasonalCatalogItems.length === 0 ? (
              <div style={{ ...emptyStyle, border: "1px solid #fcd34d", background: "#fffbeb", color: "#b45309" }}>
                {t.noSeasonal}
              </div>
            ) : (
              <div className="order-promo-grid order-seasonal-grid">
                {seasonalCatalogItems.map((item) => {
                  const sku = item.sku?.toUpperCase() || "";
                  const qty = catalogQtyMap[sku] || "";
                  const note = String((item as { seasonalNote?: string }).seasonalNote || "").trim();
                  const etaDate = String((item as { seasonalEtaDate?: string }).seasonalEtaDate || "").trim();
                  const etaPending = isSeasonalEtaPending(etaDate);
                  const etaLabel = etaDate ? formatNewItemComingDate(etaDate, lang) || etaDate : "";
                  const canOrder = isOrderableItem(item) && !etaPending;
                  return (
                    <CatalogQtyCard
                      key={item.sku}
                      item={{
                        ...item,
                        ...(etaDate ? { newItemComingDate: etaDate } : {}),
                      }}
                      qty={qty}
                      palletLabel={t.pallet}
                      justAddedLabel={t.justAdded}
                      promoNote={note || undefined}
                      inCartLabel={t.inCart}
                      promoBadgeLabel={t.seasonalBadge}
                      editLabel={t.editProduct}
                      {...adminCardProps}
                      showComingDate={Boolean(etaDate)}
                      comingDateLabel={t.etaDate}
                      lang={lang}
                      highlight
                      disabled={!canOrder}
                      unavailableNote={
                        etaPending
                          ? t.seasonalEtaBlocked.replace("{date}", etaLabel)
                          : !isOrderableItem(item) && !isReadyToOrderItem(item)
                            ? formatOrderNotAvailableMessage(item.sku || "", item.status, t)
                            : undefined
                      }
                      onAdjust={adjustCatalogQty}
                      onUpdateQty={updateCatalogQty}
                      {...favoriteCardProps(sku)}
                      {...unitCardPropsForSku(sku)}
                    />
                  );
                })}
              </div>
            )}
          </section>
        ) : mode === "promotion" ? (
          <section className="order-shop-card">
            {promotionsLoading ? (
              <div style={{ ...emptyStyle, border: "1px solid #5eead4", background: "#f0fdfa", color: "#0f766e" }}>{t.loadingPromotions}</div>
            ) : promotionItems.length === 0 ? (
              <div style={emptyStyle}>{t.noPromotions}</div>
            ) : visiblePromotionItems.length === 0 ? (
              <div style={emptyStyle}>{t.noMatches}</div>
            ) : (
              <div className="order-promo-grid">
                {visiblePromotionItems.map((item) => {
                  const sku = item.sku?.toUpperCase() || "";
                  const qty = catalogQtyMap[sku] || "";
                  const soldOut = item.remainingQty === 0;
                  const dealHighlight = soldOut ? {} : getPromotionDealHighlight(item, t);
                  const promoDealLabel = dealHighlight.headline;
                  const promoDealDetail = dealHighlight.detail;
                  const promoPriceLabel = dealHighlight.simplePrice;
                  const promoDetailsLabel = soldOut
                    ? t.promoSoldOut
                    : [formatPromoBuyXGetYPackHint(item, t), formatPromoDetails(item, t)].filter(Boolean).join(" · ");
                  const promoRemainingLabel = soldOut
                    ? t.promoSoldOut
                    : item.remainingQty !== null && item.remainingQty !== undefined
                      ? `${t.promoRemaining}: ${item.remainingQty}`
                      : undefined;
                  const bogoPack = soldOut ? null : getPromoBogoPackSize(item);
                  const catalogItem = getCatalogItemBySku(sku) || item;
                  const notOrderable = !isOrderableItem(catalogItem);
                  const cardItem = withCatalogCardFields(item, catalogItem);
                  return (
                    <CatalogQtyCard
                      key={item.sku}
                      item={cardItem}
                      qty={qty}
                      palletLabel={t.pallet}
                      justAddedLabel={t.justAdded}
                      promoNote={soldOut ? t.promoSoldOut : item.promoNote}
                      promoDealLabel={promoDealLabel}
                      promoDealDetail={promoDealDetail}
                      promoPrice={promoPriceLabel}
                      promoDetails={promoDetailsLabel}
                      promoRemaining={promoRemainingLabel}
                      bogoPackSize={bogoPack}
                      roundUpBogoLabel={bogoPack ? t.roundUpBogo.replace("{pack}", String(bogoPack)) : undefined}
                      onRoundUpBogo={bogoPack ? () => roundUpBogoQty(sku, bogoPack) : undefined}
                      inCartLabel={t.inCart}
                      promoBadgeLabel={t.promoBadge}
                      editLabel={t.editProduct}
                      {...adminCardProps}
                      highlight
                      disabled={soldOut || notOrderable}
                      unavailableNote={
                        notOrderable ? formatOrderNotAvailableMessage(sku, catalogItem.status, t) : undefined
                      }
                      onAdjust={adjustCatalogQty}
                      onUpdateQty={updateCatalogQty}
                      {...favoriteCardProps(sku)}
                      {...unitCardPropsForSku(sku)}
                    />
                  );
                })}
              </div>
            )}
          </section>
        ) : mode === "clearance" ? (
          <section className="order-shop-card">
            {clearanceItems.length > 0 ? (
              <div className="order-clearance-bulk-row">
                <button
                  type="button"
                  onClick={addAllClearanceOneCase}
                  style={{
                    border: "1px solid #ea580c",
                    background: "#ea580c",
                    color: "#fff",
                    borderRadius: 999,
                    padding: "8px 14px",
                    fontSize: 12,
                    fontWeight: 900,
                    cursor: "pointer",
                  }}
                >
                  {t.addAllClearanceOneCase}
                </button>
              </div>
            ) : null}
            {clearanceLoading ? (
              <div style={{ ...emptyStyle, border: "1px solid #fdba74", background: "#fff7ed", color: "#c2410c" }}>{t.loadingClearance}</div>
            ) : clearanceItems.length === 0 ? (
              <div style={emptyStyle}>{t.noClearance}</div>
            ) : (
              <div className="order-promo-grid">
                {clearanceItems.map((item) => {
                  const sku = item.sku?.toUpperCase() || "";
                  const qty = clearanceQtyMap[sku] || "";
                  const soldOut = item.remainingQty === 0;
                  const priceLabel = item.clearancePrice ? `${t.clearancePrice}: ${item.clearancePrice}` : undefined;
                  const detailsLabel = soldOut ? t.clearanceSoldOut : formatClearanceDetails(item, t);
                  const remainingLabel = soldOut ? t.clearanceSoldOut : item.remainingQty !== null && item.remainingQty !== undefined ? `${t.clearanceRemaining}: ${item.remainingQty}` : undefined;
                  const catalogItem = getCatalogItemBySku(sku) || item;
                  const notOrderable = !isOrderableItem(catalogItem);
                  const cardItem = withCatalogCardFields(item, catalogItem);
                  return (
                    <CatalogQtyCard key={item.sku} item={cardItem} qty={qty}
                      palletLabel={t.pallet}
                      justAddedLabel={t.justAdded}
                      promoNote={soldOut ? t.clearanceSoldOut : item.clearanceNote || t.clearanceBadge}
                      promoPrice={priceLabel} promoDetails={detailsLabel} promoRemaining={remainingLabel}
                      policyNote={soldOut ? undefined : t.clearanceNoReturn}
                      inCartLabel={t.inCart} promoBadgeLabel={t.clearanceBadge} editLabel={t.editProduct}
                      {...adminCardProps} highlight disabled={soldOut || notOrderable}
                      hideInventoryStatus
                      onAdjust={adjustClearanceQty} onUpdateQty={updateClearanceQty}
                      {...favoriteCardProps(sku)}
                      unitCaseLabel={t.unitCase}
                      unitBoxLabel={t.unitBox}
                      unitEachLabel={t.unitEach}
                      sellUnit="CS"
                    />
                  );
                })}
              </div>
            )}
          </section>
        ) : mode === "ndh" ? (
          <section className="order-shop-card">
            {ndhLoading ? (
              <div style={{ ...emptyStyle, border: "1px solid #fda4af", background: "#fff1f2", color: "#9f1239" }}>{t.loadingNdh}</div>
            ) : ndhItems.length === 0 ? (
              <div style={emptyStyle}>{t.noNdh}</div>
            ) : visibleNdhItems.length === 0 ? (
              <div style={emptyStyle}>{t.noMatches}</div>
            ) : (
              <div className="order-promo-grid">
                {visibleNdhItems.map((item) => {
                  const sku = item.sku?.toUpperCase() || "";
                  const expiryDate = item.expiryDate;
                  const qty = ndhQtyMap[ndhListingKey(sku, expiryDate)] || "";
                  const soldOut = item.remainingQty === 0;
                  const priceLabel = item.clearancePrice ? `${t.ndhPrice}: ${item.clearancePrice}` : undefined;
                  const detailsLabel = soldOut ? t.clearanceSoldOut : formatClearanceDetails(item, t);
                  const remainingLabel = soldOut ? t.clearanceSoldOut : item.remainingQty !== null && item.remainingQty !== undefined ? `${t.clearanceRemaining}: ${item.remainingQty}` : undefined;
                  const catalogItem = getCatalogItemBySku(sku) || item;
                  const cardItem = withCatalogCardFields(item, catalogItem);
                  return (
                    <CatalogQtyCard key={`${sku}-${expiryDate || ""}`} item={cardItem} qty={qty}
                      palletLabel={t.pallet}
                      justAddedLabel={t.justAdded}
                      promoNote={soldOut ? t.clearanceSoldOut : item.clearanceNote || t.ndhMode}
                      promoPrice={priceLabel} promoDetails={detailsLabel} promoRemaining={remainingLabel}
                      policyNote={soldOut ? undefined : t.clearanceNoReturn}
                      inCartLabel={t.inCart} promoBadgeLabel={t.ndhMode} editLabel={t.editProduct}
                      {...adminCardProps} highlight disabled={soldOut}
                      hideInventoryStatus
                      onAdjust={(lineSku, delta) => adjustNdhQty(lineSku, delta, expiryDate)}
                      onUpdateQty={(lineSku, value) => updateNdhQty(lineSku, value, expiryDate)}
                      {...favoriteCardProps(sku)}
                      unitCaseLabel={t.unitCase}
                      unitBoxLabel={t.unitBox}
                      unitEachLabel={t.unitEach}
                      sellUnit="CS"
                    />
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          <section className="order-shop-card order-shop-card--listing">

            {orderableCatalogItems.length === 0 ? (
              <div style={{ ...emptyStyle, marginTop: 10 }} className={catalogShowFavoritesOnly ? "order-favorites-empty" : undefined}>
                <div>
                  {catalogShowFavoritesOnly
                    ? t.noFavorites
                    : catalogShowSelectedOnly
                      ? t.noItems
                      : t.noMatches}
                </div>
                {catalogShowFavoritesOnly ? (
                  <button
                    type="button"
                    className="order-favorites-empty-btn"
                    onClick={() => setCatalogShowFavoritesOnly(false)}
                  >
                    {t.showAllCatalog}
                  </button>
                ) : null}
              </div>
            ) : (
              <CatalogVirtualGrid
                embedScroll={fullscreen}
                gridKey={`catalog:${categoryFilters.join(",")}:${brandFilter}:${catalogSearch}:${catalogShowFavoritesOnly}:${catalogShowSelectedOnly}:${catalogShowRecommendedOnly}:${showAvailableOnly}`}
                items={orderableCatalogItems}
                catalogQtyMap={catalogQtyMap}
                invoicePriceLabelForSku={invoicePriceLabelForSku}
                inCartLabel={t.inCart}
                palletLabel={t.pallet}
                justAddedLabel={t.justAdded}
                promoBadgeLabel={t.promoBadge}
                weeklyPickSkus={promoSkuSet}
                showNewProductBadge
                newProductBadgeChecker={isNewItem}
                editLabel={t.editProduct}
                lang={lang}
                showAdminEdit={showAdminEditLinks}
                onAdminCategoryChange={adminCardProps.onAdminCategoryChange}
                adminCategoryLabel={adminCardProps.adminCategoryLabel}
                adminCategoryAutoLabel={adminCardProps.adminCategoryAutoLabel}
                canOrderItem={isOrderableItem}
                orderBlockedMessage={(item) => formatOrderNotAvailableMessage(item.sku || "", item.status, t)}
                extraCardProps={(sku) => ({ ...favoriteCardProps(sku), ...unitCardPropsForSku(sku) })}
                onAdjust={adjustCatalogQty}
                onUpdateQty={updateCatalogQty}
              />
            )}
          </section>
        )}

      </div>

      <OrderCartModal
        open={showCart}
        onClose={toggleCartPanel}
        onReview={() => {
          setShowCart(false);
          openReview();
        }}
        onConfirm={() => {
          setShowCart(false);
          openReview();
        }}
        statusMessage={submitMsg}
        lang={lang}
        items={cartDisplayItems}
        nhItemsSkus={nhItemsSkuSetForOrder}
        ndhSkus={ndhSkuSetForOrder}
        lineCount={cartItemCount}
        totalCases={totalCases}
        estimatedPallets={palletEstimate.pallets}
        missingPalletLines={palletEstimate.missingLines}
        submitting={submitting}
        onAdjustQty={adjustCartLineQty}
        onQtyInput={updateCartLineQty}
        onRemove={removeSkuFromOrder}
        unavailableItems={unavailableSubmitItems}
        onRemoveUnavailable={() => {
          const removed = removeUnavailableFromOrder();
          if (removed.length > 0) {
            showTransientToast(t.unavailableRemoved.replace("{count}", String(removed.length)));
          }
        }}
        nudge={null}
        tools={
          <div className="order-cart-tools">
            <div className="order-cart-tools-row">
              <button type="button" onClick={downloadCsv} className="order-cart-tool-btn" style={secondaryButtonStyle}>
                {t.downloadCsv}
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="order-cart-tool-btn"
                style={secondaryButtonStyle}
              >
                {t.uploadCsv}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!clearOrderArmed) {
                    setClearOrderArmed(true);
                    return;
                  }
                  setClearOrderArmed(false);
                  void clearOrder();
                }}
                className="order-cart-clear-btn"
              >
                {clearOrderArmed ? t.clearConfirm : t.clearOrder}
              </button>
              <input ref={fileInputRef} type="file" accept=".csv" style={{ display: "none" }} onChange={handleUploadCsv} />
            </div>
          </div>
        }
      />

      <OrderPastOrdersModal
        open={showPastOrders}
        onClose={() => setShowPastOrders(false)}
        lang={lang}
        orders={orderHistory}
        onReorder={reorderItems}
      />

      <SkuOrderHistoryModal
        open={Boolean(skuHistorySku)}
        onClose={() => setSkuHistorySku("")}
        lang={lang}
        sku={skuHistorySku}
        accountNo={accountNo}
        invoicePricingEnabled={invoicePricingEnabled}
        entries={skuOrderHistoryIndex.get(skuHistorySku) || []}
        currentQty={catalogQtyMap[skuHistorySku] || ""}
        onAddQty={(qty) => {
          if (!skuHistorySku || qty <= 0) return;
          updateCatalogQty(skuHistorySku, String(qty));
          showTransientToast(
            t.historyQtyAdded.replace("{sku}", skuHistorySku).replace("{qty}", String(qty)),
            2200
          );
        }}
      />

      <OrderBarcodeScanner
        open={barcodeScannerOpen}
        onClose={() => setBarcodeScannerOpen(false)}
        onScan={handleBarcodeScan}
        labels={{
          title: t.scanBarcodeTitle,
          hint: t.scanBarcodeHint,
          close: t.close,
          cameraError: t.scanBarcodeCameraError,
          torchOn: t.scanBarcodeTorchOn,
          torchOff: t.scanBarcodeTorchOff,
        }}
      />

      <OrderFloatingCartFab
        count={cartItemCount}
        label={t.cartSummary}
        hidden={showCart || showPastOrders || showReview || Boolean(skuHistorySku) || barcodeScannerOpen}
        onClick={() => (showCart ? toggleCartPanel() : setShowCart(true))}
      />

      <OrderNoticePopup ready={ready} />

      {(toastMsg || submitMsg) && !showCart ? (
        <div
          className={`order-floating-toast${(toastMsg || submitMsg).toLowerCase().includes("failed") ? " is-error" : " is-ok"}`}
          role="status"
          onClick={dismissFloatingNotice}
        >
          {toastMsg || submitMsg}
        </div>
      ) : null}

        <OrderReviewModal
          open={showReview}
          onClose={() => setShowReview(false)}
          lang={lang}
          items={cartDisplayItems}
          warnings={orderReviewWarnings}
          unavailableItems={unavailableSubmitItems}
          clearanceUpsellLines={[]}
          onAddUpsellCase={(sku) => adjustQtyForSku(sku, 1, "clearance")}
          onAddAllClearanceUpsell={() => {}}
          nhItemsSkus={nhItemsSkuSetForOrder}
          ndhSkus={ndhSkuSetForOrder}
          promoDealBySku={promoDealBySku}
          accountNo={accountNo}
          storeName={storeName}
          phone={phone}
          note={note}
          totalCases={totalCases}
          estimatedPallets={palletEstimate.pallets}
          submitting={submitting}
          onAdjustQty={adjustCartLineQty}
          onQtyInput={updateCartLineQty}
          onRemove={removeSkuFromOrder}
          onRemoveUnavailable={() => {
            const removed = removeUnavailableFromOrder();
            if (removed.length > 0) {
              showTransientToast(t.unavailableRemoved.replace("{count}", String(removed.length)));
            }
          }}
          onRemoveUnavailableAndSubmit={removeUnavailableAndSubmit}
          onSubmit={submitOrder}
        />

        <OrderSubmittedModal
          open={Boolean(lastSubmittedRef)}
          onDone={() => {
            setLastSubmittedRef("");
            setLastSubmittedItems([]);
          }}
          lang={lang}
          orderRef={lastSubmittedRef}
          items={lastSubmittedItems}
          suggestLines={[]}
          onAddSuggestCase={() => {}}
          onAddAllSuggest={() => {}}
          onBrowseWeeklyPicks={() => {
            setLastSubmittedRef("");
            setLastSubmittedItems([]);
            changeMode("promotion");
          }}
        />
    </main>
  );
}

