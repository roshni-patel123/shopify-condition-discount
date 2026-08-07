import { useEffect, useMemo, useRef, useState } from "react";
import {
  useFetcher,
  useLoaderData,
  useNavigation,
} from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { SHIPPING_COUNTRIES } from "../../models/discounts/rules";
import {
  discountToExportRow,
  downloadCsvFile,
  getSampleCsv,
  rowsToCsv,
} from "../../models/discounts/csv";
import { AppLoader } from "./AppLoader";
import "./discount-index.css";

export default function DiscountIndexPage() {
  const { shopifyFunctions, appDiscounts, shop, graphqlError } =
    useLoaderData();
  const navigation = useNavigation();
  const isPageLoading = navigation.state === "loading";
  const fetcher = useFetcher();
  const importFetcher = useFetcher();
  const syncFetcher = useFetcher();
  const customersFetcher = useFetcher();
  const tagsFetcher = useFetcher();
  const segmentsFetcher = useFetcher();
  const shopify = useAppBridge();
  const importFileRef = useRef(null);

  const [classType, setClassType] = useState("code");
  const [title, setTitle] = useState("");
  const [code, setCode] = useState("");
  const [functionId, setFunctionId] = useState(shopifyFunctions[0]?.id || "");
  const [offerType, setOfferType] = useState("product");
  const [discountType, setDiscountType] = useState("percentage");
  const [value, setValue] = useState("10");
  const [buyQuantity, setBuyQuantity] = useState("1");
  const [getQuantity, setGetQuantity] = useState("1");

  const [includeProducts, setIncludeProducts] = useState([]);
  const [excludeProducts, setExcludeProducts] = useState([]);
  const [includeCollections, setIncludeCollections] = useState([]);
  const [excludeCollections, setExcludeCollections] = useState([]);
  const [vendors, setVendors] = useState("");
  const [excludeVendors, setExcludeVendors] = useState("");
  const [customerTags, setCustomerTags] = useState([]);
  const [customerSegments, setCustomerSegments] = useState([]);
  const [priority, setPriority] = useState("10");
  const [editingChildListId, setEditingChildListId] = useState("");
  const [customerEligibility, setCustomerEligibility] = useState("all");
  const [includeCustomers, setIncludeCustomers] = useState([]);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerBrowseOpen, setCustomerBrowseOpen] = useState(false);
  const [customerDraft, setCustomerDraft] = useState([]);
  const [customerModalSearch, setCustomerModalSearch] = useState("");
  const [tagBrowseOpen, setTagBrowseOpen] = useState(false);
  const [tagDraft, setTagDraft] = useState([]);
  const [tagModalSearch, setTagModalSearch] = useState("");
  const [tagSearch, setTagSearch] = useState("");
  const [segmentBrowseOpen, setSegmentBrowseOpen] = useState(false);
  const [segmentDraft, setSegmentDraft] = useState([]);
  const [segmentModalSearch, setSegmentModalSearch] = useState("");
  const [segmentSearch, setSegmentSearch] = useState("");
  const [countryEligibility, setCountryEligibility] = useState("all");
  const [includeCountries, setIncludeCountries] = useState([]);
  const [countrySearch, setCountrySearch] = useState("");
  const [countryBrowseOpen, setCountryBrowseOpen] = useState(false);
  const [countryDraft, setCountryDraft] = useState([]);
  const [countryModalSearch, setCountryModalSearch] = useState("");
  const [minimumSubtotal, setMinimumSubtotal] = useState("0");
  const [maximumSubtotal, setMaximumSubtotal] = useState("0");
  const [minimumQuantity, setMinimumQuantity] = useState("0");
  const [maximumQuantity, setMaximumQuantity] = useState("0");
  const [usageLimitPerCoupon, setUsageLimitPerCoupon] = useState("0");
  const [usageLimitPerUser, setUsageLimitPerUser] = useState("0");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [discountPage, setDiscountPage] = useState(1);
  const [listTab, setListTab] = useState("automatic"); // automatic | code
  const [pageView, setPageView] = useState("list"); // list | form
  const [editingNodeId, setEditingNodeId] = useState("");
  const [editingNodeTypename, setEditingNodeTypename] = useState("");
  const [formKey, setFormKey] = useState(0);
  const [formBaseline, setFormBaseline] = useState("");
  const [confirmDialog, setConfirmDialog] = useState(null);
  const handledFetcherDataRef = useRef(null);
  const captureBaselineRef = useRef(false);

  const DISCOUNTS_PER_PAGE = 10;
  const isLoading = ["loading", "submitting"].includes(fetcher.state);
  const isEditing = Boolean(editingChildListId || editingNodeId);

  const formSnapshot = useMemo(() => {
    const normList = (arr) =>
      [...(arr || [])].map(String).filter(Boolean).sort();
    const normSegments = (arr) =>
      [...(arr || [])]
        .map((seg) =>
          typeof seg === "string"
            ? seg
            : String(seg?.id || seg?.name || ""),
        )
        .filter(Boolean)
        .sort();
    return JSON.stringify({
      title: String(title || ""),
      code: String(code || ""),
      classType,
      offerType,
      discountType,
      value: String(value || ""),
      buyQuantity: String(buyQuantity || "1"),
      getQuantity: String(getQuantity || "1"),
      priority: String(priority || "10"),
      includeProducts: normList(includeProducts),
      excludeProducts: normList(excludeProducts),
      includeCollections: normList(includeCollections),
      excludeCollections: normList(excludeCollections),
      vendors: String(vendors || "").trim(),
      excludeVendors: String(excludeVendors || "").trim(),
      customerTags: normList(customerTags),
      customerSegments: normSegments(customerSegments),
      customerEligibility,
      includeCustomers: normList(includeCustomers),
      countryEligibility,
      includeCountries: normList(includeCountries),
      minimumSubtotal: String(minimumSubtotal || "0"),
      maximumSubtotal: String(maximumSubtotal || "0"),
      minimumQuantity: String(minimumQuantity || "0"),
      maximumQuantity: String(maximumQuantity || "0"),
      usageLimitPerCoupon: String(usageLimitPerCoupon || "0"),
      usageLimitPerUser: String(usageLimitPerUser || "0"),
      startDate: String(startDate || ""),
      endDate: String(endDate || ""),
    });
  }, [
    title,
    code,
    classType,
    offerType,
    discountType,
    value,
    buyQuantity,
    getQuantity,
    priority,
    includeProducts,
    excludeProducts,
    includeCollections,
    excludeCollections,
    vendors,
    excludeVendors,
    customerTags,
    customerSegments,
    customerEligibility,
    includeCustomers,
    countryEligibility,
    includeCountries,
    minimumSubtotal,
    maximumSubtotal,
    minimumQuantity,
    maximumQuantity,
    usageLimitPerCoupon,
    usageLimitPerUser,
    startDate,
    endDate,
  ]);

  const isDirty = !isEditing || formSnapshot !== formBaseline;

  useEffect(() => {
    if (!captureBaselineRef.current) return;
    if (pageView !== "form" || !isEditing) return;
    captureBaselineRef.current = false;
    setFormBaseline(formSnapshot);
  }, [formSnapshot, pageView, isEditing]);

  const isAutomaticRow = (d) =>
    Boolean(d.isChild) || d.__typename === "DiscountAutomaticApp";
  const isCodeRow = (d) => d.__typename === "DiscountCodeApp";

  const automaticDiscounts = appDiscounts.filter(isAutomaticRow);
  const codeDiscounts = appDiscounts.filter(isCodeRow);
  const filteredDiscounts =
    listTab === "code" ? codeDiscounts : automaticDiscounts;

  const automaticActiveCount = automaticDiscounts.filter(
    (d) => (d.status || "").toLowerCase() === "active",
  ).length;
  const codeActiveCount = codeDiscounts.filter(
    (d) => (d.status || "").toLowerCase() === "active",
  ).length;

  const discountTotalPages = Math.max(
    1,
    Math.ceil(filteredDiscounts.length / DISCOUNTS_PER_PAGE),
  );
  const paginatedDiscounts = filteredDiscounts.slice(
    (discountPage - 1) * DISCOUNTS_PER_PAGE,
    discountPage * DISCOUNTS_PER_PAGE,
  );

  useEffect(() => {
    if (discountPage > discountTotalPages) {
      setDiscountPage(discountTotalPages);
    }
  }, [discountPage, discountTotalPages]);

  useEffect(() => {
    setDiscountPage(1);
  }, [listTab]);

  const allCustomers = customersFetcher.data?.customers || [];

  const filterCustomerList = (list, query) => {
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (customer) =>
        (customer.displayName || "").toLowerCase().includes(q) ||
        (customer.email || "").toLowerCase().includes(q),
    );
  };

  const filteredModalCustomers = filterCustomerList(
    allCustomers,
    customerModalSearch,
  );

  const selectedCustomerMeta = includeCustomers
    .map((id) => {
      const found = allCustomers.find((c) => c.id === id);
      return (
        found || {
          id,
          displayName: id.split("/").pop() || "Customer",
          email: "",
        }
      );
    })
    .filter((customer) => {
      const q = customerSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        (customer.displayName || "").toLowerCase().includes(q) ||
        (customer.email || "").toLowerCase().includes(q)
      );
    });

  useEffect(() => {
    if (
      (customerEligibility === "specific" || customerBrowseOpen) &&
      customersFetcher.state === "idle" &&
      !customersFetcher.data
    ) {
      customersFetcher.load("/app/customers");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once when needed
  }, [
    customerEligibility,
    customerBrowseOpen,
    customersFetcher.state,
    customersFetcher.data,
  ]);

  const filterCountryList = (list, query) => {
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (country) =>
        country.name.toLowerCase().includes(q) ||
        country.code.toLowerCase().includes(q),
    );
  };

  const filteredModalCountries = filterCountryList(
    SHIPPING_COUNTRIES,
    countryModalSearch,
  );

  const openCustomerBrowse = (initialSearch = "") => {
    setCustomerDraft([...includeCustomers]);
    setCustomerModalSearch(initialSearch);
    setCustomerBrowseOpen(true);
    if (customersFetcher.state === "idle" && !customersFetcher.data) {
      customersFetcher.load("/app/customers");
    }
  };

  const toggleCustomerDraft = (customerId) => {
    setCustomerDraft((prev) =>
      prev.includes(customerId)
        ? prev.filter((id) => id !== customerId)
        : [...prev, customerId],
    );
  };

  const addDraftCustomers = () => {
    setIncludeCustomers(customerDraft);
    setCustomerBrowseOpen(false);
    setCustomerSearch("");
  };

  const removeCustomer = (customerId) => {
    setIncludeCustomers((prev) => prev.filter((id) => id !== customerId));
  };

  const allTags = tagsFetcher.data?.tags || [];
  const allSegments = segmentsFetcher.data?.segments || [];

  const openTagBrowse = (initialSearch = "") => {
    setTagDraft([...customerTags]);
    setTagModalSearch(initialSearch);
    setTagBrowseOpen(true);
    if (tagsFetcher.state === "idle" && !tagsFetcher.data) {
      tagsFetcher.load("/app/customer-tags");
    }
  };

  const toggleTagDraft = (tag) => {
    setTagDraft((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  };

  const addDraftTags = () => {
    setCustomerTags(tagDraft);
    setTagBrowseOpen(false);
    setTagSearch("");
  };

  const removeTag = (tag) => {
    setCustomerTags((prev) => prev.filter((t) => t !== tag));
  };

  const filteredModalTags = (() => {
    const q = tagModalSearch.trim().toLowerCase();
    if (!q) return allTags;
    return allTags.filter((tag) => String(tag).toLowerCase().includes(q));
  })();

  const openSegmentBrowse = (initialSearch = "") => {
    setSegmentDraft(customerSegments.map((s) => s.id));
    setSegmentModalSearch(initialSearch);
    setSegmentBrowseOpen(true);
    if (segmentsFetcher.state === "idle" && !segmentsFetcher.data) {
      segmentsFetcher.load("/app/segments");
    }
  };

  const toggleSegmentDraft = (segmentId) => {
    setSegmentDraft((prev) =>
      prev.includes(segmentId)
        ? prev.filter((id) => id !== segmentId)
        : [...prev, segmentId],
    );
  };

  const addDraftSegments = () => {
    const selected = allSegments.filter((s) => segmentDraft.includes(s.id));
    // Keep previously selected segments that may not be in the loaded page
    const extras = customerSegments.filter(
      (s) =>
        segmentDraft.includes(s.id) &&
        !selected.some((x) => x.id === s.id),
    );
    setCustomerSegments([...selected, ...extras]);
    setSegmentBrowseOpen(false);
    setSegmentSearch("");
  };

  const removeSegment = (segmentId) => {
    setCustomerSegments((prev) => prev.filter((s) => s.id !== segmentId));
  };

  const filteredModalSegments = (() => {
    const q = segmentModalSearch.trim().toLowerCase();
    if (!q) return allSegments;
    return allSegments.filter(
      (seg) =>
        String(seg.name).toLowerCase().includes(q) ||
        String(seg.id).toLowerCase().includes(q),
    );
  })();

  const openCountryBrowse = (initialSearch = "") => {
    setCountryDraft([...includeCountries]);
    setCountryModalSearch(initialSearch);
    setCountryBrowseOpen(true);
  };

  const toggleCountryDraft = (countryCode) => {
    setCountryDraft((prev) =>
      prev.includes(countryCode)
        ? prev.filter((code) => code !== countryCode)
        : [...prev, countryCode],
    );
  };

  const addDraftCountries = () => {
    setIncludeCountries(countryDraft);
    setCountryBrowseOpen(false);
    setCountrySearch("");
  };

  const removeCountry = (countryCode) => {
    setIncludeCountries((prev) => prev.filter((code) => code !== countryCode));
  };

  const selectedCountryMeta = includeCountries
    .map((code) => SHIPPING_COUNTRIES.find((c) => c.code === code) || { code, name: code })
    .filter((country) => {
      const q = countrySearch.trim().toLowerCase();
      if (!q) return true;
      return (
        country.name.toLowerCase().includes(q) ||
        country.code.toLowerCase().includes(q)
      );
    });

  useEffect(() => {
    if (shopifyFunctions.length > 0 && !functionId) {
      setFunctionId(shopifyFunctions[0].id);
    }
  }, [shopifyFunctions, functionId]);

  const resetFormFields = () => {
    setEditingChildListId("");
    setEditingNodeId("");
    setEditingNodeTypename("");
    setTitle("");
    setCode("");
    setOfferType("product");
    setDiscountType("percentage");
    setValue("10");
    setBuyQuantity("1");
    setGetQuantity("1");
    setPriority("10");
    setIncludeProducts([]);
    setExcludeProducts([]);
    setIncludeCollections([]);
    setExcludeCollections([]);
    setVendors("");
    setExcludeVendors("");
    setCustomerTags([]);
    setCustomerSegments([]);
    setCustomerEligibility("all");
    setIncludeCustomers([]);
    setCountryEligibility("all");
    setIncludeCountries([]);
    setMinimumSubtotal("0");
    setMaximumSubtotal("0");
    setMinimumQuantity("0");
    setMaximumQuantity("0");
    setUsageLimitPerCoupon("0");
    setUsageLimitPerUser("0");
    setStartDate("");
    setEndDate("");
    setFormKey((k) => k + 1);
    setFormBaseline("");
  };

  const requestLeaveForm = () => {
    if (pageView === "form" && isEditing && isDirty) {
      setConfirmDialog({
        title: "Unsaved changes",
        message: "You have unsaved changes. Leave without saving?",
        confirmLabel: "Leave",
        tone: "critical",
        onConfirm: () => goToList(),
      });
      return;
    }
    goToList();
  };

  const askDeleteDiscount = (discount) => {
    const isCode = discount.__typename === "DiscountCodeApp";
    const isChild = Boolean(discount.isChild);
    setConfirmDialog({
      title: isCode ? "Delete discount code" : "Delete automatic discount",
      message: isCode
        ? `Delete “${discount.title}”? This cannot be undone.`
        : `Delete “${discount.title}”? This cannot be undone.`,
      confirmLabel: "Delete",
      tone: "critical",
      onConfirm: () => {
        const data = isChild
          ? { intent: "deleteChild", childListId: discount.id }
          : {
              intent: "deleteNode",
              discountNodeId: discount.id,
              discountTypename: discount.__typename || "",
            };
        fetcher.submit(data, { method: "post" });
        shopify.toast.show(
          isCode ? "Deleting discount code…" : "Deleting discount…",
        );
      },
    });
  };

  const goToList = () => {
    resetFormFields();
    setPageView("list");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openCreateForm = (preferredType) => {
    resetFormFields();
    const nextType =
      preferredType === "code" || preferredType === "automatic"
        ? preferredType
        : listTab === "code"
          ? "code"
          : "automatic";
    setClassType(nextType);
    setListTab(nextType === "code" ? "code" : "automatic");
    setPageView("form");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => {
    if (!fetcher.data) return;
    if (handledFetcherDataRef.current === fetcher.data) return;
    handledFetcherDataRef.current = fetcher.data;

    if (fetcher.data.error) {
      shopify.toast.show(String(fetcher.data.error), { isError: true });
      return;
    }

    if (!fetcher.data.success) return;

    if (fetcher.data.redirectUrl) {
      shopify.toast.show("Discount created successfully!");
      goToList();
      window.open(fetcher.data.redirectUrl, "_top");
      return;
    }

    if (fetcher.data.message) {
      shopify.toast.show(fetcher.data.message);
    }

    // Leave edit mode after create/update (not after activate/deactivate/delete)
    if (
      fetcher.data.clearForm ||
      fetcher.data.childId ||
      /updated|created/i.test(String(fetcher.data.message || ""))
    ) {
      goToList();
    }
  }, [fetcher.data, shopify]);

  const handledImportDataRef = useRef(null);
  useEffect(() => {
    if (!importFetcher.data) return;
    if (handledImportDataRef.current === importFetcher.data) return;
    handledImportDataRef.current = importFetcher.data;

    if (importFetcher.data.error) {
      shopify.toast.show(String(importFetcher.data.error), { isError: true });
      return;
    }

    if (importFetcher.data.message) {
      shopify.toast.show(String(importFetcher.data.message), {
        isError: Number(importFetcher.data.imported || 0) === 0,
      });
    }

    const rowErrors = importFetcher.data.errors;
    if (Array.isArray(rowErrors) && rowErrors.length > 0) {
      const preview = rowErrors
        .slice(0, 3)
        .map((e) => (e.row ? `Row ${e.row}: ${e.message}` : e.message))
        .join(" · ");
      shopify.toast.show(preview, { isError: true });
    }
  }, [importFetcher.data, shopify]);

  const handleExportCsv = () => {
    const rows = (appDiscounts || []).map(discountToExportRow);
    const csv = rowsToCsv(rows);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadCsvFile(`condition-discounts-export-${stamp}.csv`, csv);
    shopify.toast.show(`Exported ${rows.length} discount(s).`);
  };

  const handleSampleCsv = () => {
    downloadCsvFile("condition-discounts-sample.csv", getSampleCsv());
    shopify.toast.show("Sample CSV downloaded.");
  };

  const handleImportFileChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    try {
      const text = await file.text();
      if (!String(text).trim()) {
        shopify.toast.show("CSV file is empty.", { isError: true });
        return;
      }
      const body = new FormData();
      body.set("intent", "importCsv");
      body.set("csv", text);
      body.set("functionId", shopifyFunctions[0]?.id || functionId || "");
      importFetcher.submit(body, { method: "post" });
      shopify.toast.show("Importing discounts…");
    } catch {
      shopify.toast.show("Could not read CSV file.", { isError: true });
    }
  };

  const isImporting = importFetcher.state !== "idle";

  const loadDiscountIntoForm = (discount) => {
    const conditions = discount.conditions || {};
    const isCode = discount.__typename === "DiscountCodeApp";
    setFormKey((k) => k + 1);
    if (discount.isChild) {
      setEditingChildListId(discount.id);
      setEditingNodeId("");
      setEditingNodeTypename("");
      setClassType("automatic");
      setListTab("automatic");
    } else {
      setEditingChildListId("");
      setEditingNodeId(discount.id);
      setEditingNodeTypename(discount.__typename || "");
      setClassType(isCode ? "code" : "automatic");
      setListTab(isCode ? "code" : "automatic");
    }
    setTitle(discount.title || "");
    setCode(discount.codes?.nodes?.[0]?.code || "");
    setOfferType(discount.offerType || "product");
    setDiscountType(discount.discountType || "percentage");
    setValue(String(discount.value ?? "10"));
    setBuyQuantity(String(discount.buyQuantity ?? "1"));
    setGetQuantity(String(discount.getQuantity ?? "1"));
    setPriority(String(discount.priority ?? 10));
    setIncludeProducts(conditions.includeProducts || []);
    setExcludeProducts(conditions.excludeProducts || []);
    setIncludeCollections(
      conditions.includeCollections || discount.includeCollectionIds || [],
    );
    setExcludeCollections(
      conditions.excludeCollections || discount.excludeCollectionIds || [],
    );
    setVendors((conditions.vendors || []).join(", "));
    setExcludeVendors((conditions.excludeVendors || []).join(", "));
    setCustomerTags(
      Array.isArray(conditions.customerTags)
        ? conditions.customerTags.map(String).filter(Boolean)
        : [],
    );
    setCustomerSegments(
      Array.isArray(conditions.customerSegments)
        ? conditions.customerSegments
            .map((seg) =>
              typeof seg === "string"
                ? { id: seg, name: seg }
                : { id: seg?.id || seg?.name, name: seg?.name || seg?.id },
            )
            .filter((seg) => seg.id && seg.name)
        : [],
    );
    setIncludeCustomers(conditions.includeCustomers || []);
    setCustomerEligibility(
      (conditions.includeCustomers || []).length > 0 ? "specific" : "all",
    );
    setCountryEligibility(conditions.countryEligibility || "all");
    setIncludeCountries(conditions.includeCountries || []);
    setMinimumSubtotal(String(conditions.minimumSubtotal ?? "0"));
    setMaximumSubtotal(String(conditions.maximumSubtotal ?? "0"));
    setMinimumQuantity(String(conditions.minimumQuantity ?? "0"));
    setMaximumQuantity(String(conditions.maximumQuantity ?? "0"));
    setUsageLimitPerCoupon(String(conditions.usageLimitPerCoupon ?? "0"));
    setUsageLimitPerUser(String(conditions.usageLimitPerUser ?? "0"));
    setStartDate(conditions.startDate || "");
    setEndDate(conditions.endDate || "");
    captureBaselineRef.current = true;
    setPageView("form");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => {
    if (syncFetcher.data?.synced) {
      shopify.toast.show(
        syncFetcher.data.message ||
          `Synced ${syncFetcher.data.syncedCount} discount(s)`,
      );
    }
  }, [syncFetcher.data, shopify]);

  const onSelectResources = async (type, currentSelection, setSelection) => {
    try {
      const selection = await shopify.resourcePicker({
        type,
        multiple: true,
        selectionIds: currentSelection.map((id) => ({ id })),
        action: "select",
      });
      if (selection) {
        setSelection(selection.map((item) => item.id));
      }
    } catch {
      shopify.toast.show("Could not open resource picker");
    }
  };

  const hasErrors = fetcher.data?.errors || fetcher.data?.error;
  const isSyncing = syncFetcher.state !== "idle";
  const isBusyOverlay = isSyncing || isImporting;

  if (isPageLoading) {
    return <AppLoader message="Loading Condition Discount…" />;
  }

  return (
    <div className="dd">
      {isBusyOverlay ? (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 2000,
            background: "rgba(255,255,255,0.72)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <AppLoader
            message={
              isImporting
                ? "Importing discounts from CSV…"
                : "Syncing collection rules…"
            }
          />
        </div>
      ) : null}

      <header className="dd-hero">
        <div>
          <div className="dd-kicker">
            <span />
            Condition Discount
          </div>
          <h1>
            {pageView === "form"
              ? editingChildListId || editingNodeId
                ? "Edit your discount"
                : "Create a new discount"
              : "Build smarter discounts, faster"}
          </h1>
          <p>
            {pageView === "form"
              ? "Fill in the conditions below, then save. Use Back to return to your discount list."
              : "Create automatic offers and discount codes with products, collections, vendors, tags, and cart rules — then manage them from one clear list."}
          </p>
          <div className="dd-hero-actions">
            {pageView === "list" ? (
              <button
                type="button"
                className={`dd-btn-create ${listTab === "code" ? "dd-btn-create--code" : ""}`}
                onClick={() => openCreateForm()}
              >
                + Create discount
              </button>
            ) : (
              <button type="button" className="dd-btn-back" onClick={requestLeaveForm}>
                ← Back to list
              </button>
            )}
            {pageView === "list" ? (
              <>
                <button
                  type="button"
                  className="dd-picker-btn"
                  onClick={handleSampleCsv}
                >
                  Sample CSV
                </button>
                <button
                  type="button"
                  className="dd-picker-btn"
                  onClick={() => importFileRef.current?.click()}
                  disabled={isImporting}
                >
                  {isImporting ? "Importing…" : "Import CSV"}
                </button>
                <button
                  type="button"
                  className="dd-picker-btn"
                  onClick={handleExportCsv}
                  disabled={!appDiscounts?.length}
                >
                  Export CSV
                </button>
                <input
                  ref={importFileRef}
                  type="file"
                  accept=".csv,text/csv"
                  style={{ display: "none" }}
                  onChange={handleImportFileChange}
                />
                <syncFetcher.Form method="post">
                  <input type="hidden" name="intent" value="syncCollections" />
                  <button
                    type="submit"
                    className="dd-picker-btn"
                    disabled={syncFetcher.state !== "idle"}
                  >
                    {syncFetcher.state !== "idle"
                      ? "Syncing…"
                      : "Sync collection rules"}
                  </button>
                </syncFetcher.Form>
              </>
            ) : null}
          </div>
          {syncFetcher.data?.synced ? (
            <p style={{ marginTop: 10, color: "var(--ok-ink)", fontSize: "0.85rem", fontWeight: 600 }}>
              {syncFetcher.data.message}
            </p>
          ) : null}
        </div>
        {pageView === "list" ? (
        <div className="dd-stats">
          <div className="dd-stat">
            <strong>{automaticDiscounts.length}</strong>
            <span>Automatic</span>
          </div>
          <div className="dd-stat">
            <strong>{automaticActiveCount}</strong>
            <span>Auto active</span>
          </div>
          <div className="dd-stat">
            <strong>{codeDiscounts.length}</strong>
            <span>Codes</span>
          </div>
          <div className="dd-stat">
            <strong>{codeActiveCount}</strong>
            <span>Codes active</span>
          </div>
        </div>
        ) : null}
      </header>

      {graphqlError ? (
        <div className="dd-alert dd-alert--danger">
          <strong>Could not load discount data</strong>
          {graphqlError}
        </div>
      ) : null}

      <div
        className={`dd-grid ${
          pageView === "form" ? "dd-grid--form" : "dd-grid--list"
        }`}
      >
        {pageView === "list" ? (
        <section className="dd-panel">
          <div className="dd-panel-head">
            <div>
              <h2>Your discounts</h2>
              <p>
                {listTab === "code"
                  ? "Discount codes customers enter at checkout. Edit, pause, or delete anytime."
                  : "Automatic offers applied at cart. Edit, pause, or delete anytime."}
              </p>
            </div>
            <div className="dd-panel-head-actions">
              <button
                type="button"
                className={`dd-btn-create ${listTab === "code" ? "dd-btn-create--code" : ""}`}
                onClick={() => openCreateForm()}
              >
                + Create discount
              </button>
            </div>
          </div>
          <div className="dd-panel-body">
            <div
              className={`dd-tabs ${listTab === "code" ? "dd-tabs--codes" : ""}`}
              role="tablist"
              aria-label="Discount type"
            >
              <button
                type="button"
                role="tab"
                aria-selected={listTab === "automatic"}
                className={`dd-tab ${listTab === "automatic" ? "dd-tab--active" : ""}`}
                onClick={() => {
                  setListTab("automatic");
                  setClassType("automatic");
                }}
              >
                Automatic
                <span className="dd-tab-count">
                  {automaticDiscounts.length}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={listTab === "code"}
                className={`dd-tab ${listTab === "code" ? "dd-tab--active" : ""}`}
                onClick={() => {
                  setListTab("code");
                  setClassType("code");
                }}
              >
                Discount codes
                <span className="dd-tab-count">{codeDiscounts.length}</span>
              </button>
            </div>

            {filteredDiscounts.length === 0 ? (
              <div className="dd-empty">
                <div className="dd-empty-icon">%</div>
                <h3>
                  No {listTab === "code" ? "discount codes" : "automatic discounts"}{" "}
                  yet
                </h3>
                <p>
                  Click <strong>Create discount</strong> to add your first{" "}
                  {listTab === "code" ? "code" : "automatic"} offer.
                </p>
                <button
                  type="button"
                  className={`dd-btn-create ${listTab === "code" ? "dd-btn-create--code" : ""}`}
                  style={{ marginTop: 16 }}
                  onClick={() => openCreateForm()}
                >
                  + Create discount
                </button>
              </div>
            ) : (
              <>
                <div className="dd-list">
                  {paginatedDiscounts.map((discount) => {
                    const isChild = Boolean(discount.isChild);
                    const isCode = discount.__typename === "DiscountCodeApp";
                    const discountCode = isCode
                      ? discount.codes?.nodes?.[0]?.code
                      : null;
                    const status = (discount.status || "").toLowerCase();
                    const isActive =
                      status === "active" && discount.enabled !== false;

                    return (
                      <article
                        key={discount.id}
                        className={`dd-item ${isCode ? "dd-item--code" : ""}`}
                      >
                        <div className="dd-item-main">
                          <button
                            type="button"
                            className="dd-item-title"
                            onClick={() => loadDiscountIntoForm(discount)}
                            title="Open to update this discount"
                          >
                            {discount.title}
                          </button>
                          {isCode && discountCode ? (
                            <div className="dd-code-badge">
                              <span className="dd-code-badge-label">Code</span>
                              <code>{discountCode}</code>
                            </div>
                          ) : null}
                          <div className="dd-meta">
                            {!isCode ? (
                              <span className="dd-chip">Automatic</span>
                            ) : null}
                            {discount.offerType ? (
                              <span className="dd-chip dd-chip--type">
                                {discount.offerType}
                              </span>
                            ) : null}
                            {discount.value != null && discount.discountType ? (
                              <span className="dd-chip dd-chip--type">
                                {discount.discountType === "percentage"
                                  ? `${discount.value}%`
                                  : `$${discount.value}`}
                              </span>
                            ) : null}
                            <span
                              className={`dd-chip ${
                                isActive ? "dd-chip--active" : "dd-chip--expired"
                              }`}
                            >
                              {isActive
                                ? "Active"
                                : String(discount.status || "Inactive")
                                    .toLowerCase()
                                    .replace(/^\w/, (c) => c.toUpperCase())}
                            </span>
                          </div>
                        </div>
                        <div className="dd-item-actions">
                          <button
                            type="button"
                            className="dd-manage"
                            onClick={() => loadDiscountIntoForm(discount)}
                          >
                            Edit
                          </button>
                          {isChild ? (
                            <>
                              <fetcher.Form
                                method="post"
                                onSubmit={() => {
                                  shopify.toast.show(
                                    discount.enabled === false
                                      ? "Activating discount…"
                                      : "Deactivating discount…",
                                  );
                                }}
                              >
                                <input
                                  type="hidden"
                                  name="intent"
                                  value="toggleChild"
                                />
                                <input
                                  type="hidden"
                                  name="childListId"
                                  value={discount.id}
                                />
                                <button type="submit" className="dd-page-btn">
                                  {discount.enabled === false
                                    ? "Activate"
                                    : "Deactivate"}
                                </button>
                              </fetcher.Form>
                              <button
                                type="button"
                                className="dd-page-btn dd-page-btn--danger"
                                onClick={() => askDeleteDiscount(discount)}
                              >
                                Delete
                              </button>
                            </>
                          ) : (
                            <>
                              <fetcher.Form
                                method="post"
                                onSubmit={() => {
                                  shopify.toast.show(
                                    isActive
                                      ? "Deactivating discount…"
                                      : "Activating discount…",
                                  );
                                }}
                              >
                                <input
                                  type="hidden"
                                  name="intent"
                                  value="toggleNode"
                                />
                                <input
                                  type="hidden"
                                  name="discountNodeId"
                                  value={discount.id}
                                />
                                <input
                                  type="hidden"
                                  name="discountTypename"
                                  value={discount.__typename || ""}
                                />
                                <input
                                  type="hidden"
                                  name="currentlyActive"
                                  value={isActive ? "true" : "false"}
                                />
                                <button type="submit" className="dd-page-btn">
                                  {isActive ? "Deactivate" : "Activate"}
                                </button>
                              </fetcher.Form>
                              <button
                                type="button"
                                className="dd-page-btn dd-page-btn--danger"
                                onClick={() => askDeleteDiscount(discount)}
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>

                {discountTotalPages > 1 ? (
                  <div className="dd-pagination">
                    <span className="dd-pagination-info">
                      Showing {(discountPage - 1) * DISCOUNTS_PER_PAGE + 1}–
                      {Math.min(
                        discountPage * DISCOUNTS_PER_PAGE,
                        filteredDiscounts.length,
                      )}{" "}
                      of {filteredDiscounts.length}
                    </span>
                    <div className="dd-pagination-actions">
                      <button
                        type="button"
                        className="dd-page-btn"
                        disabled={discountPage <= 1}
                        onClick={() =>
                          setDiscountPage((page) => Math.max(1, page - 1))
                        }
                      >
                        Previous
                      </button>
                      <span className="dd-page-num">
                        Page {discountPage} / {discountTotalPages}
                      </span>
                      <button
                        type="button"
                        className="dd-page-btn"
                        disabled={discountPage >= discountTotalPages}
                        onClick={() =>
                          setDiscountPage((page) =>
                            Math.min(discountTotalPages, page + 1),
                          )
                        }
                      >
                        Next
                      </button>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </section>
        ) : (
        <aside className="dd-panel dd-panel--form">
          <div className="dd-panel-head">
            <div>
              <h2>
                {editingChildListId || editingNodeId
                  ? "Edit discount"
                  : classType === "code"
                    ? "Create discount code"
                    : "Create automatic discount"}
              </h2>
              <p>
                {editingChildListId || editingNodeId
                  ? isDirty
                    ? "Update conditions, then click Save changes."
                    : "No changes yet — edit a field to enable Save, or go back to the list."
                  : classType === "code"
                    ? "Customers enter this code at checkout. Usage limits and dates apply here."
                    : "Applies automatically at cart when conditions match."}
              </p>
            </div>
            <div className="dd-panel-head-actions">
              <button type="button" className="dd-btn-back" onClick={requestLeaveForm}>
                ← Back to list
              </button>
            </div>
          </div>
          <div className="dd-panel-body dd-create-body">
            {hasErrors ? (
              <div className="dd-alert dd-alert--danger" style={{ marginBottom: 14 }}>
                <strong>Could not save discount</strong>
                {fetcher.data?.error ? <div>{fetcher.data.error}</div> : null}
                {fetcher.data?.errors ? (
                  <ul>
                    {fetcher.data.errors.map((err, idx) => (
                      <li key={idx}>{err.message}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {shopifyFunctions.length === 0 ? (
              <div className="dd-alert dd-alert--warn">
                <strong>No discount functions found</strong>
                Deploy with <strong>shopify app deploy</strong>, then refresh.
              </div>
            ) : (
              <fetcher.Form
                method="post"
                className="dd-form"
                key={formKey}
                onSubmit={(e) => {
                  if (isEditing && !isDirty) {
                    e.preventDefault();
                  }
                }}
              >
                {editingChildListId ? (
                  <>
                    <input type="hidden" name="intent" value="updateChild" />
                    <input
                      type="hidden"
                      name="childListId"
                      value={editingChildListId}
                    />
                  </>
                ) : editingNodeId ? (
                  <>
                    <input type="hidden" name="intent" value="updateNode" />
                    <input
                      type="hidden"
                      name="discountNodeId"
                      value={editingNodeId}
                    />
                    <input
                      type="hidden"
                      name="discountTypename"
                      value={editingNodeTypename}
                    />
                  </>
                ) : null}
                <input
                  type="hidden"
                  name="includeProducts"
                  value={JSON.stringify(includeProducts)}
                />
                <input
                  type="hidden"
                  name="excludeProducts"
                  value={JSON.stringify(excludeProducts)}
                />
                <input
                  type="hidden"
                  name="includeCollections"
                  value={JSON.stringify(includeCollections)}
                />
                <input
                  type="hidden"
                  name="excludeCollections"
                  value={JSON.stringify(excludeCollections)}
                />
                <input
                  type="hidden"
                  name="includeCustomers"
                  value={JSON.stringify(includeCustomers)}
                />
                <input
                  type="hidden"
                  name="customerEligibility"
                  value={customerEligibility}
                />
                <input
                  type="hidden"
                  name="countryEligibility"
                  value={countryEligibility}
                />
                <input
                  type="hidden"
                  name="includeCountries"
                  value={JSON.stringify(includeCountries)}
                />
                <input
                  type="hidden"
                  name="customerTags"
                  value={JSON.stringify(customerTags)}
                />
                <input
                  type="hidden"
                  name="customerSegments"
                  value={JSON.stringify(customerSegments)}
                />

                <div className="dd-field">
                  <label>Campaign type</label>
                  <div className="dd-segment dd-segment--campaign">
                    <label>
                      <input
                        type="radio"
                        name="classType"
                        value="code"
                        checked={classType === "code"}
                        disabled={Boolean(editingChildListId || editingNodeId)}
                        onChange={() => {
                          setClassType("code");
                          setListTab("code");
                        }}
                      />
                      <span>Discount code</span>
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="classType"
                        value="automatic"
                        checked={classType === "automatic"}
                        disabled={Boolean(editingChildListId || editingNodeId)}
                        onChange={() => {
                          setClassType("automatic");
                          setListTab("automatic");
                        }}
                      />
                      <span>Automatic</span>
                    </label>
                  </div>
                </div>

                <div className="dd-field">
                  <label htmlFor="functionId">Discount function</label>
                  <select
                    id="functionId"
                    name="functionId"
                    className="dd-select"
                    value={functionId}
                    onChange={(e) => setFunctionId(e.target.value)}
                  >
                    {shopifyFunctions.map((fn) => (
                      <option key={fn.id} value={fn.id}>
                        {fn.title}
                      </option>
                    ))}
                  </select>
                </div>

                <p className="dd-section-title">Offer type</p>

                <div className="dd-field">
                  <label htmlFor="offerType">What kind of discount?</label>
                  <select
                    id="offerType"
                    name="offerType"
                    className="dd-select"
                    value={offerType}
                    onChange={(e) => {
                      const next = e.target.value;
                      setOfferType(next);
                      if (next === "shipping") {
                        setDiscountType("percentage");
                        setValue("100");
                      } else if (next === "bxgy") {
                        setDiscountType("percentage");
                        setValue("100");
                      } else {
                        setCountryEligibility("all");
                        setIncludeCountries([]);
                      }
                    }}
                  >
                    <option value="product">Amount off products</option>
                    <option value="order">Amount off order</option>
                    <option value="shipping">Free shipping</option>
                    <option value="bxgy">Buy X get Y</option>
                  </select>
                </div>

                {offerType === "bxgy" ? (
                  <div className="dd-row">
                    <div className="dd-field">
                      <label htmlFor="buyQuantity">Customer buys</label>
                      <input
                        id="buyQuantity"
                        name="buyQuantity"
                        type="number"
                        className="dd-input"
                        min="1"
                        value={buyQuantity}
                        onChange={(e) => setBuyQuantity(e.target.value)}
                      />
                    </div>
                    <div className="dd-field">
                      <label htmlFor="getQuantity">Customer gets</label>
                      <input
                        id="getQuantity"
                        name="getQuantity"
                        type="number"
                        className="dd-input"
                        min="1"
                        value={getQuantity}
                        onChange={(e) => setGetQuantity(e.target.value)}
                      />
                    </div>
                  </div>
                ) : null}

                {offerType === "shipping" ? (
                  <>
                    <input type="hidden" name="discountType" value="percentage" />
                    <input type="hidden" name="value" value="100" />
                  </>
                ) : null}

                <div className="dd-row">
                  <div className="dd-field">
                    <label htmlFor="discountType">
                      {offerType === "shipping"
                        ? "Shipping discount method"
                        : offerType === "bxgy"
                          ? "Get Y discount method"
                          : "Method"}
                    </label>
                    <select
                      id="discountType"
                      name={offerType === "shipping" ? undefined : "discountType"}
                      className="dd-select"
                      value={discountType}
                      onChange={(e) => setDiscountType(e.target.value)}
                      disabled={offerType === "shipping"}
                    >
                      <option value="percentage">Percentage (%)</option>
                      <option value="fixed_amount">Fixed amount</option>
                    </select>
                  </div>
                  <div className="dd-field">
                    <label htmlFor="value">
                      {offerType === "shipping"
                        ? "Shipping off (%)"
                        : offerType === "bxgy"
                          ? "Discount on get items (%)"
                          : "Value"}
                    </label>
                    <input
                      id="value"
                      name={offerType === "shipping" ? undefined : "value"}
                      type="number"
                      className="dd-input"
                      min="0"
                      step="any"
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                      required={offerType !== "shipping"}
                      disabled={offerType === "shipping"}
                    />
                  </div>
                </div>

                <div className="dd-field">
                  <label htmlFor="title">Title</label>
                  <input
                    id="title"
                    name="title"
                    className="dd-input"
                    placeholder="e.g. Summer sale 20% off"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                  />
                </div>

                {classType === "code" ? (
                  <div className="dd-field dd-field--code">
                    <label htmlFor="code">Code customers will enter</label>
                    <input
                      id="code"
                      name="code"
                      className="dd-input dd-input--code"
                      placeholder="e.g. SAVE20"
                      value={code}
                      onChange={(e) => setCode(e.target.value.toUpperCase())}
                      required
                      disabled={Boolean(editingNodeId)}
                    />
                    <p className="dd-hint">
                      {editingNodeId
                        ? "Code string can’t be changed after create — update title and conditions instead."
                        : "Use letters and numbers. Shown in monospace so it’s easy to verify."}
                    </p>
                  </div>
                ) : null}

                {offerType === "shipping" ? (
                  <>
                    <p className="dd-section-title">Countries</p>
                    <div className="dd-field">
                      <div className="dd-segment">
                        <label>
                          <input
                            type="radio"
                            name="countryEligibilityUi"
                            value="all"
                            checked={countryEligibility === "all"}
                            onChange={() => {
                              setCountryEligibility("all");
                              setIncludeCountries([]);
                            }}
                          />
                          <span>All countries</span>
                        </label>
                        <label>
                          <input
                            type="radio"
                            name="countryEligibilityUi"
                            value="selected"
                            checked={countryEligibility === "selected"}
                            onChange={() => setCountryEligibility("selected")}
                          />
                          <span>Selected countries</span>
                        </label>
                      </div>
                    </div>

                    {countryEligibility === "selected" ? (
                      <div className="dd-field">
                        <div className="dd-search-browse">
                          <input
                            id="countrySearch"
                            className="dd-input"
                            placeholder="Search countries"
                            value={
                              countryBrowseOpen
                                ? countryModalSearch
                                : countrySearch
                            }
                            onChange={(e) => {
                              const q = e.target.value;
                              setCountrySearch(q);
                              if (!countryBrowseOpen) {
                                openCountryBrowse(q);
                              } else {
                                setCountryModalSearch(q);
                              }
                            }}
                            onFocus={() => {
                              if (!countryBrowseOpen) {
                                openCountryBrowse(countrySearch);
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="dd-browse-btn"
                            onClick={() => openCountryBrowse(countrySearch)}
                          >
                            Browse
                          </button>
                        </div>

                        {includeCountries.length > 0 ? (
                          <div className="dd-country-chips">
                            {selectedCountryMeta.map((country) => (
                              <span
                                key={country.code}
                                className="dd-country-chip"
                              >
                                <span className="dd-chip-text">
                                  <strong>{country.name}</strong>
                                  <small>{country.code}</small>
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Remove ${country.name}`}
                                  onClick={() => removeCountry(country.code)}
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <div
                            className="dd-customer-empty"
                            style={{ marginTop: 8 }}
                          >
                            No countries selected yet. Use Browse to add some.
                          </div>
                        )}
                      </div>
                    ) : null}
                  </>
                ) : null}

                <p className="dd-section-title">Customer eligibility</p>

                <div className="dd-field">
                  <label>Who can use this discount?</label>
                  <div className="dd-segment">
                    <label>
                      <input
                        type="radio"
                        name="customerEligibilityUi"
                        value="all"
                        checked={customerEligibility === "all"}
                        onChange={() => {
                          setCustomerEligibility("all");
                          setIncludeCustomers([]);
                        }}
                      />
                      <span>All customers</span>
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="customerEligibilityUi"
                        value="specific"
                        checked={customerEligibility === "specific"}
                        onChange={() => setCustomerEligibility("specific")}
                      />
                      <span>Specific customers</span>
                    </label>
                  </div>
                </div>

                {customerEligibility === "specific" ? (
                  <div className="dd-field">
                    <div className="dd-search-browse">
                      <input
                        id="customerSearch"
                        className="dd-input"
                        placeholder="Search customers"
                        value={
                          customerBrowseOpen
                            ? customerModalSearch
                            : customerSearch
                        }
                        onChange={(e) => {
                          const q = e.target.value;
                          setCustomerSearch(q);
                          if (!customerBrowseOpen) {
                            openCustomerBrowse(q);
                          } else {
                            setCustomerModalSearch(q);
                          }
                        }}
                        onFocus={() => {
                          if (!customerBrowseOpen) {
                            openCustomerBrowse(customerSearch);
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="dd-browse-btn"
                        onClick={() => openCustomerBrowse(customerSearch)}
                      >
                        Browse
                      </button>
                    </div>

                    {includeCustomers.length > 0 ? (
                      <div className="dd-country-chips">
                        {selectedCustomerMeta.map((customer) => (
                          <span key={customer.id} className="dd-country-chip">
                            <span className="dd-chip-text">
                              <strong>
                                {customer.displayName || "Customer"}
                              </strong>
                              <small>{customer.email || "No email"}</small>
                            </span>
                            <button
                              type="button"
                              aria-label={`Remove ${customer.displayName || "customer"}`}
                              onClick={() => removeCustomer(customer.id)}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div
                        className="dd-customer-empty"
                        style={{ marginTop: 8 }}
                      >
                        No customers selected yet. Use Browse to add some.
                      </div>
                    )}
                  </div>
                ) : null}

                <p className="dd-section-title">Products & collections</p>

                <div className="dd-field">
                  <div className="dd-picker-row">
                    <button
                      type="button"
                      className="dd-picker-btn"
                      onClick={() =>
                        onSelectResources(
                          "product",
                          includeProducts,
                          setIncludeProducts,
                        )
                      }
                    >
                      Include products
                    </button>
                    <span className="dd-picker-count">
                      {includeProducts.length} selected
                    </span>
                  </div>
                </div>

                <div className="dd-field">
                  <div className="dd-picker-row">
                    <button
                      type="button"
                      className="dd-picker-btn"
                      onClick={() =>
                        onSelectResources(
                          "product",
                          excludeProducts,
                          setExcludeProducts,
                        )
                      }
                    >
                      Exclude products
                    </button>
                    <span className="dd-picker-count">
                      {excludeProducts.length} selected
                    </span>
                  </div>
                </div>

                <div className="dd-field">
                  <div className="dd-picker-row">
                    <button
                      type="button"
                      className="dd-picker-btn"
                      onClick={() =>
                        onSelectResources(
                          "collection",
                          includeCollections,
                          setIncludeCollections,
                        )
                      }
                    >
                      Include collections
                    </button>
                    <span className="dd-picker-count">
                      {includeCollections.length} selected
                    </span>
                  </div>
                </div>

                <div className="dd-field">
                  <div className="dd-picker-row">
                    <button
                      type="button"
                      className="dd-picker-btn"
                      onClick={() =>
                        onSelectResources(
                          "collection",
                          excludeCollections,
                          setExcludeCollections,
                        )
                      }
                    >
                      Exclude collections
                    </button>
                    <span className="dd-picker-count">
                      {excludeCollections.length} selected
                    </span>
                  </div>
                </div>

                <p className="dd-section-title">Vendors & tags</p>

                <div className="dd-field">
                  <label htmlFor="vendors">Include vendors</label>
                  <input
                    id="vendors"
                    name="vendors"
                    className="dd-input"
                    placeholder="Brand A, Brand B"
                    value={vendors}
                    onChange={(e) => setVendors(e.target.value)}
                  />
                </div>

                <div className="dd-field">
                  <label htmlFor="excludeVendors">Exclude vendors</label>
                  <input
                    id="excludeVendors"
                    name="excludeVendors"
                    className="dd-input"
                    placeholder="Brand C"
                    value={excludeVendors}
                    onChange={(e) => setExcludeVendors(e.target.value)}
                  />
                </div>

                <div className="dd-field">
                  <label>Customer tags</label>
                  <div className="dd-search-browse">
                    <input
                      className="dd-input"
                      placeholder="Search tags"
                      value={tagBrowseOpen ? tagModalSearch : tagSearch}
                      onChange={(e) => {
                        const q = e.target.value;
                        setTagSearch(q);
                        if (!tagBrowseOpen) {
                          openTagBrowse(q);
                        } else {
                          setTagModalSearch(q);
                        }
                      }}
                      onFocus={() => {
                        if (!tagBrowseOpen) openTagBrowse(tagSearch);
                      }}
                    />
                    <button
                      type="button"
                      className="dd-browse-btn"
                      onClick={() => openTagBrowse(tagSearch)}
                    >
                      Browse
                    </button>
                  </div>
                  {customerTags.length > 0 ? (
                    <div className="dd-country-chips">
                      {customerTags.map((tag) => (
                        <span key={tag} className="dd-country-chip">
                          <span className="dd-chip-text">
                            <strong>{tag}</strong>
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove ${tag}`}
                            onClick={() => removeTag(tag)}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="dd-customer-empty" style={{ marginTop: 8 }}>
                      No tags selected. Use Browse to select customer tags.
                    </div>
                  )}
                  <p className="dd-hint">
                    Customer must have at least one of these tags (logged-in).
                  </p>
                </div>

                <div className="dd-field">
                  <label>Customer groups / segments</label>
                  <div className="dd-search-browse">
                    <input
                      className="dd-input"
                      placeholder="Search segments"
                      value={
                        segmentBrowseOpen ? segmentModalSearch : segmentSearch
                      }
                      onChange={(e) => {
                        const q = e.target.value;
                        setSegmentSearch(q);
                        if (!segmentBrowseOpen) {
                          openSegmentBrowse(q);
                        } else {
                          setSegmentModalSearch(q);
                        }
                      }}
                      onFocus={() => {
                        if (!segmentBrowseOpen) {
                          openSegmentBrowse(segmentSearch);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="dd-browse-btn"
                      onClick={() => openSegmentBrowse(segmentSearch)}
                    >
                      Browse
                    </button>
                  </div>
                  {customerSegments.length > 0 ? (
                    <div className="dd-country-chips">
                      {customerSegments.map((seg) => (
                        <span key={seg.id} className="dd-country-chip">
                          <span className="dd-chip-text">
                            <strong>{seg.name}</strong>
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove ${seg.name}`}
                            onClick={() => removeSegment(seg.id)}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="dd-customer-empty" style={{ marginTop: 8 }}>
                      No segments selected. Use Browse to select Shopify
                      segments.
                    </div>
                  )}
                  <p className="dd-hint">
                    Selected Shopify customer segments (stored on the offer).
                    Tags above are used for checkout matching.
                  </p>
                </div>

                <div className="dd-field">
                  <label htmlFor="priority">Priority</label>
                  <input
                    id="priority"
                    name="priority"
                    type="number"
                    className="dd-input"
                    min="1"
                    step="1"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                  />
                  <p className="dd-hint">
                    Lower number runs first. Conditional offers beat catch‑all
                    “all products” tests (like TEST 12).
                  </p>
                </div>

                <p className="dd-section-title">Cart requirements</p>

                <div className="dd-row-3">
                  <div className="dd-field">
                    <label htmlFor="minimumSubtotal">Min subtotal</label>
                    <input
                      id="minimumSubtotal"
                      name="minimumSubtotal"
                      type="number"
                      className="dd-input"
                      min="0"
                      step="any"
                      value={minimumSubtotal}
                      onChange={(e) => setMinimumSubtotal(e.target.value)}
                    />
                  </div>
                  <div className="dd-field">
                    <label htmlFor="maximumSubtotal">Max subtotal</label>
                    <input
                      id="maximumSubtotal"
                      name="maximumSubtotal"
                      type="number"
                      className="dd-input"
                      min="0"
                      step="any"
                      value={maximumSubtotal}
                      onChange={(e) => setMaximumSubtotal(e.target.value)}
                    />
                  </div>
                  <div className="dd-field">
                    <label htmlFor="minimumQuantity">Min quantity</label>
                    <input
                      id="minimumQuantity"
                      name="minimumQuantity"
                      type="number"
                      className="dd-input"
                      min="0"
                      step="1"
                      value={minimumQuantity}
                      onChange={(e) => setMinimumQuantity(e.target.value)}
                    />
                  </div>
                </div>

                <p className="dd-section-title">Item limits</p>

                <div className="dd-field">
                  <label htmlFor="maximumQuantity">
                    Max quantity (reject if over)
                  </label>
                  <input
                    id="maximumQuantity"
                    name="maximumQuantity"
                    type="number"
                    className="dd-input"
                    min="0"
                    step="1"
                    value={maximumQuantity}
                    onChange={(e) => setMaximumQuantity(e.target.value)}
                  />
                </div>

                <p className="dd-section-title">Maximum discount uses</p>

                <div className="dd-field">
                  <label htmlFor="usageLimitPerCoupon">
                    Total times this code can be used
                  </label>
                  <input
                    id="usageLimitPerCoupon"
                    name="usageLimitPerCoupon"
                    type="number"
                    className="dd-input"
                    min="0"
                    step="1"
                    placeholder="Leave 0 for unlimited"
                    value={usageLimitPerCoupon}
                    onChange={(e) => setUsageLimitPerCoupon(e.target.value)}
                  />
                </div>

                <div className="dd-field">
                  <label className="dd-check">
                    <input
                      type="checkbox"
                      checked={Number(usageLimitPerUser) > 0}
                      onChange={(e) =>
                        setUsageLimitPerUser(e.target.checked ? "1" : "0")
                      }
                    />
                    <input
                      type="hidden"
                      name="usageLimitPerUser"
                      value={usageLimitPerUser}
                    />
                    <span>Limit to one use per customer</span>
                  </label>
                </div>

                <p className="dd-section-title">Schedule</p>

                <div className="dd-row">
                  <div className="dd-field">
                    <label htmlFor="startDate">Start date</label>
                    <input
                      id="startDate"
                      name="startDate"
                      type="date"
                      className="dd-input"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                    />
                  </div>
                  <div className="dd-field">
                    <label htmlFor="endDate">End date</label>
                    <input
                      id="endDate"
                      name="endDate"
                      type="date"
                      className="dd-input"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="dd-submit"
                  disabled={isLoading || (isEditing && !isDirty)}
                  title={
                    isEditing && !isDirty
                      ? "No changes to save"
                      : undefined
                  }
                >
                  {isLoading
                    ? "Saving..."
                    : isEditing
                      ? isDirty
                        ? "Save changes"
                        : "No changes"
                      : classType === "code"
                        ? "Create discount code"
                        : "Create automatic discount"}
                </button>
                {isEditing ? (
                  <button
                    type="button"
                    className="dd-page-btn"
                    style={{ marginTop: 8, width: "100%" }}
                    onClick={requestLeaveForm}
                  >
                    {isDirty ? "Cancel" : "Back to list"}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="dd-page-btn"
                    style={{ marginTop: 8, width: "100%" }}
                    onClick={requestLeaveForm}
                  >
                    Cancel — back to list
                  </button>
                )}
                {isEditing && isDirty ? (
                  <p className="dd-hint" style={{ color: "var(--warn-ink)" }}>
                    You have unsaved changes — click Save changes to apply them.
                  </p>
                ) : null}
                <p className="dd-hint">
                  {classType === "code"
                    ? "Discount codes are real Shopify code discounts. They appear in Admin → Discounts and work at checkout when customers enter the code. Leave a field at 0 or empty to skip that rule."
                    : "Automatic offers are stored as children on Catalog / Shipping parents (metafield kept under ~8KB so Functions apply at cart & checkout). When a parent fills up, Catalog 2 / Shipping 2 is created automatically. Shopify still caps active automatic parent shells at 25. Leave a field at 0 or empty to skip that rule."}
                </p>
              </fetcher.Form>
            )}
          </div>
        </aside>
        )}
      </div>

      {confirmDialog ? (
        <div
          className="dd-modal-backdrop"
          onClick={() => setConfirmDialog(null)}
        >
          <div
            className="dd-modal dd-modal--confirm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dd-modal-header">
              <h3 id="confirm-modal-title">{confirmDialog.title}</h3>
              <button
                type="button"
                className="dd-modal-close"
                aria-label="Close"
                onClick={() => setConfirmDialog(null)}
              >
                ×
              </button>
            </div>
            <div className="dd-modal-body">
              <p style={{ margin: 0, color: "var(--ink-soft)", lineHeight: 1.5 }}>
                {confirmDialog.message}
              </p>
            </div>
            <div className="dd-modal-footer">
              <button
                type="button"
                className="dd-modal-cancel"
                onClick={() => setConfirmDialog(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`dd-modal-add${
                  confirmDialog.tone === "critical"
                    ? " dd-modal-add--danger"
                    : ""
                }`}
                onClick={() => {
                  const action = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  action?.();
                }}
              >
                {confirmDialog.confirmLabel || "Confirm"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {customerBrowseOpen ? (
        <div
          className="dd-modal-backdrop"
          onClick={() => setCustomerBrowseOpen(false)}
        >
          <div
            className="dd-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="customer-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dd-modal-header">
              <h3 id="customer-modal-title">Add customers</h3>
              <button
                type="button"
                className="dd-modal-close"
                aria-label="Close"
                onClick={() => setCustomerBrowseOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="dd-modal-body">
              <input
                className="dd-input"
                placeholder="Search customers"
                value={customerModalSearch}
                onChange={(e) => setCustomerModalSearch(e.target.value)}
                style={{ marginBottom: 10 }}
                autoFocus
              />
              <div className="dd-customer-box">
                {customersFetcher.state !== "idle" && !customersFetcher.data ? (
                  <div className="dd-customer-empty">Loading customers…</div>
                ) : allCustomers.length === 0 ? (
                  <div className="dd-customer-empty">
                    {customersFetcher.data?.error
                      ? customersFetcher.data.error
                      : "No customers found. Check the read_customers scope, then try again."}
                  </div>
                ) : filteredModalCustomers.length === 0 ? (
                  <div className="dd-customer-empty">
                    No customers match your search.
                  </div>
                ) : (
                  <div className="dd-customer-list" style={{ maxHeight: 360 }}>
                    {filteredModalCustomers.map((customer) => (
                      <label key={customer.id} className="dd-customer-item">
                        <input
                          type="checkbox"
                          checked={customerDraft.includes(customer.id)}
                          onChange={() => toggleCustomerDraft(customer.id)}
                        />
                        <span>
                          <strong>{customer.displayName || "Customer"}</strong>
                          <span>{customer.email || "No email"}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="dd-modal-footer">
              <button
                type="button"
                className="dd-modal-cancel"
                onClick={() => setCustomerBrowseOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="dd-modal-add"
                disabled={customerDraft.length === 0}
                onClick={addDraftCustomers}
              >
                Add
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {tagBrowseOpen ? (
        <div
          className="dd-modal-backdrop"
          onClick={() => setTagBrowseOpen(false)}
        >
          <div
            className="dd-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tag-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dd-modal-header">
              <h3 id="tag-modal-title">Select customer tags</h3>
              <button
                type="button"
                className="dd-modal-close"
                aria-label="Close"
                onClick={() => setTagBrowseOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="dd-modal-body">
              <input
                className="dd-input"
                placeholder="Search tags"
                value={tagModalSearch}
                onChange={(e) => setTagModalSearch(e.target.value)}
                style={{ marginBottom: 10 }}
                autoFocus
              />
              <div className="dd-customer-box">
                {tagsFetcher.state !== "idle" && !tagsFetcher.data ? (
                  <div className="dd-customer-empty">Loading tags…</div>
                ) : allTags.length === 0 ? (
                  <div className="dd-customer-empty">
                    {tagsFetcher.data?.error
                      ? tagsFetcher.data.error
                      : "No customer tags found on this shop."}
                  </div>
                ) : filteredModalTags.length === 0 ? (
                  <div className="dd-customer-empty">
                    No tags match your search.
                  </div>
                ) : (
                  <div className="dd-customer-list" style={{ maxHeight: 360 }}>
                    {filteredModalTags.map((tag) => (
                      <label key={tag} className="dd-customer-item">
                        <input
                          type="checkbox"
                          checked={tagDraft.includes(tag)}
                          onChange={() => toggleTagDraft(tag)}
                        />
                        <span>
                          <strong>{tag}</strong>
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="dd-modal-footer">
              <button
                type="button"
                className="dd-modal-cancel"
                onClick={() => setTagBrowseOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="dd-modal-add"
                disabled={tagDraft.length === 0}
                onClick={addDraftTags}
              >
                Add
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {segmentBrowseOpen ? (
        <div
          className="dd-modal-backdrop"
          onClick={() => setSegmentBrowseOpen(false)}
        >
          <div
            className="dd-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="segment-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dd-modal-header">
              <h3 id="segment-modal-title">Select customer segments</h3>
              <button
                type="button"
                className="dd-modal-close"
                aria-label="Close"
                onClick={() => setSegmentBrowseOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="dd-modal-body">
              <input
                className="dd-input"
                placeholder="Search segments"
                value={segmentModalSearch}
                onChange={(e) => setSegmentModalSearch(e.target.value)}
                style={{ marginBottom: 10 }}
                autoFocus
              />
              <div className="dd-customer-box">
                {segmentsFetcher.state !== "idle" && !segmentsFetcher.data ? (
                  <div className="dd-customer-empty">Loading segments…</div>
                ) : allSegments.length === 0 ? (
                  <div className="dd-customer-empty">
                    {segmentsFetcher.data?.error
                      ? segmentsFetcher.data.error
                      : "No segments found. Create segments in Shopify Admin → Customers → Segments."}
                  </div>
                ) : filteredModalSegments.length === 0 ? (
                  <div className="dd-customer-empty">
                    No segments match your search.
                  </div>
                ) : (
                  <div className="dd-customer-list" style={{ maxHeight: 360 }}>
                    {filteredModalSegments.map((seg) => (
                      <label key={seg.id} className="dd-customer-item">
                        <input
                          type="checkbox"
                          checked={segmentDraft.includes(seg.id)}
                          onChange={() => toggleSegmentDraft(seg.id)}
                        />
                        <span>
                          <strong>{seg.name}</strong>
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="dd-modal-footer">
              <button
                type="button"
                className="dd-modal-cancel"
                onClick={() => setSegmentBrowseOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="dd-modal-add"
                disabled={segmentDraft.length === 0}
                onClick={addDraftSegments}
              >
                Add
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {countryBrowseOpen ? (
        <div
          className="dd-modal-backdrop"
          onClick={() => setCountryBrowseOpen(false)}
        >
          <div
            className="dd-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="country-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dd-modal-header">
              <h3 id="country-modal-title">Add countries</h3>
              <button
                type="button"
                className="dd-modal-close"
                aria-label="Close"
                onClick={() => setCountryBrowseOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="dd-modal-body">
              <input
                className="dd-input"
                placeholder="Search countries"
                value={countryModalSearch}
                onChange={(e) => setCountryModalSearch(e.target.value)}
                style={{ marginBottom: 10 }}
                autoFocus
              />
              <div className="dd-customer-box">
                {filteredModalCountries.length === 0 ? (
                  <div className="dd-customer-empty">
                    No countries match your search.
                  </div>
                ) : (
                  <div className="dd-customer-list" style={{ maxHeight: 360 }}>
                    {filteredModalCountries.map((country) => (
                      <label key={country.code} className="dd-customer-item">
                        <input
                          type="checkbox"
                          checked={countryDraft.includes(country.code)}
                          onChange={() => toggleCountryDraft(country.code)}
                        />
                        <span>
                          <strong>{country.name}</strong>
                          <span>{country.code}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="dd-modal-footer">
              <button
                type="button"
                className="dd-modal-cancel"
                onClick={() => setCountryBrowseOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="dd-modal-add"
                disabled={countryDraft.length === 0}
                onClick={addDraftCountries}
              >
                Add
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
