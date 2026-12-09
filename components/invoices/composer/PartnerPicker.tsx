// components/invoices/composer/PartnerPicker.tsx
// The one required field of the document: ONE search over all partner
// sources (spec 2026-12-05 §4/§6), grouped, in the 2026-11 composer styling
// (SPEC §8.3, tokens.md §6.18): a 42px field, a popover list with the typed
// match in bold and the city on the right.
//   Saját partnereim (always, instant, client-side — INV-18, no chip cap)
//   → InvoHub-felhasználók → Cégadatbázis → NAV adózói nyilvántartás
//   (remote groups from usePartnerSearch, server-enforced privacy) →
//   "+ Új partner: „…"" as the last row.
// States: empty (recent + 3-character hint), 1–2 characters (own only),
// loading (skeleton rows for the remote groups), no results, rate limited,
// remote error with retry. A remote failure never blocks own partners or
// manual entry.
// ARIA 1.2 combobox: focus stays in the input; ArrowDown/ArrowUp/Home/End move
// over OPTIONS only (headers and hints are not options), Enter picks, Escape
// closes and keeps the text, Tab closes without picking.
import * as React from "react";
import { Box } from "@/components/ui/box";
import { Input, InputField } from "@/components/ui/input";
import { Pressable } from "@/components/ui/pressable";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import { PartnerListOverlay } from "@/components/invoices/composer/PartnerListOverlay";
import { highlightParts } from "@/components/invoices/composer/composer-view";
import type { Client } from "@/lib/clients/service";
import type { PartnerSuggestion } from "@/lib/clients/suggestions-core";
import type { PartnerSearchGroup, PartnerSearchHit, RemoteSource } from "@/lib/partners/types";

const MAX_RESULTS = 8;
const MIN_REMOTE_CHARS = 3;
const SKELETON_ROWS = 3;

export type PartnerRemoteStatus = "idle" | "loading" | "ready" | "rate_limited" | "error";

function matchesQuery(client: Client, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  return client.name.toLowerCase().includes(q) || (client.taxNumber ?? "").toLowerCase().includes(q);
}

const taxBase = (taxNumber: string | undefined | null) => (taxNumber ?? "").replace(/\D/g, "").slice(0, 8);

const GROUP_KEYS: Record<RemoteSource, { title: string; note?: string }> = {
  network: { title: "invoices.partnerSearch.groupNetwork", note: "invoices.partnerSearch.groupNetworkNote" },
  directory: { title: "invoices.partnerSearch.groupDirectory" },
  nav: { title: "invoices.partnerSearch.groupNav", note: "invoices.partnerSearch.groupNavNote" },
};

type Entry =
  | { kind: "client"; key: string; client: Client }
  | { kind: "suggestion"; key: string; suggestion: PartnerSuggestion }
  | { kind: "hit"; key: string; hit: PartnerSearchHit }
  | { kind: "new"; key: string };

export function PartnerPicker({
  inputRef,
  clients,
  recentClients,
  value,
  onChangeText,
  onSelect,
  onCreateNew,
  remoteGroups = [],
  remoteStatus = "idle",
  retryAfterSeconds = 0,
  onRetryRemote,
  onSelectHit,
  onSearchFocus,
  onSearchBlur,
  suggestions = [],
  onSelectSuggestion,
  error,
  t,
}: {
  inputRef?: React.RefObject<{ focus: () => void } | null>;
  clients: Client[];
  recentClients: Client[];
  value: string;
  onChangeText: (value: string) => void;
  onSelect: (client: Client) => void;
  onCreateNew: (input: {
    name: string;
    email: string;
    taxNumber: string;
    zip: string;
    city: string;
    address: string;
  }) => Promise<void> | void;
  /** Remote groups from GET /api/partners/search, already in the fixed order. */
  remoteGroups?: PartnerSearchGroup[];
  remoteStatus?: PartnerRemoteStatus;
  retryAfterSeconds?: number;
  onRetryRemote?: () => void;
  /** A hit was picked. May return a promise (resolving an EV's address): the row shows a spinner until it settles. */
  onSelectHit?: (hit: PartnerSearchHit) => Promise<void> | void;
  /** The field gained / lost focus: the search hook resumes / drops its hits. */
  onSearchFocus?: () => void;
  onSearchBlur?: () => void;
  /**
   * Partners already invoiced (GET /api/clients/suggestions), most recent
   * first. Picking one goes through onSelectSuggestion (partner + usual
   * settings); without that handler the list is ignored.
   */
  suggestions?: PartnerSuggestion[];
  onSelectSuggestion?: (suggestion: PartnerSuggestion) => void;
  error?: string;
  t: (key: string, opts?: Record<string, unknown>) => string;
}) {
  const [focused, setFocused] = React.useState(false);
  const [active, setActive] = React.useState(-1);
  const [resolvingKey, setResolvingKey] = React.useState<string | null>(null);
  const anchorRef = React.useRef<unknown>(null);
  // Set when a row is picked; the (web) input keeps focus, so the list is kept
  // closed until the user types again or re-focuses the field.
  const [dismissed, setDismissed] = React.useState(false);
  const query = value.trim();
  const remoteEligible = query.length >= MIN_REMOTE_CHARS;

  const offered = onSelectSuggestion ? suggestions : [];
  const offeredIds = React.useMemo(
    () => new Set(offered.map((s) => s.partner.clientId).filter(Boolean) as string[]),
    [offered]
  );

  // A saved partner already offered as a suggestion is not listed twice.
  const results = React.useMemo(
    () =>
      clients
        .filter((client) => matchesQuery(client, value) && !offeredIds.has(client.id))
        .slice(0, MAX_RESULTS),
    [clients, value, offeredIds]
  );

  // A company we already have saved is not offered a second time (same törzsszám).
  const visibleGroups = React.useMemo(() => {
    if (!remoteEligible) return [];
    const savedTax = new Set(clients.map((c) => taxBase(c.taxNumber)).filter(Boolean));
    return remoteGroups
      .map((group) => ({
        source: group.source,
        hits: group.hits.filter((hit) => !hit.taxNumber || !savedTax.has(taxBase(hit.taxNumber))),
      }))
      .filter((group) => group.hits.length > 0);
  }, [clients, remoteGroups, remoteEligible]);

  const typing = query.length > 0;
  const showResults = focused && !dismissed && typing;
  const showRecent =
    focused && !dismissed && !typing && (offered.length > 0 || recentClients.length > 0);
  const showEmptyHint = focused && !dismissed && !typing;
  const open = showResults || showRecent || showEmptyHint;

  // The flat list of options: the ONLY things keyboard navigation visits.
  const entries = React.useMemo<Entry[]>(() => {
    const suggestionEntries = offered.map(
      (suggestion, i): Entry => ({ kind: "suggestion", key: `s-${suggestion.partner.clientId ?? i}-${i}`, suggestion })
    );
    if (showRecent) {
      return offered.length > 0
        ? suggestionEntries
        : recentClients.map((client): Entry => ({ kind: "client", key: `c-${client.id}`, client }));
    }
    if (!showResults) return [];
    return [
      ...suggestionEntries,
      ...results.map((client): Entry => ({ kind: "client", key: `c-${client.id}`, client })),
      ...visibleGroups.flatMap((group) => group.hits.map((hit): Entry => ({ kind: "hit", key: `h-${hit.key}`, hit }))),
      { kind: "new", key: "new" },
    ];
  }, [showRecent, showResults, recentClients, results, visibleGroups, offered]);

  const indexOf = (key: string) => entries.findIndex((entry) => entry.key === key);

  React.useEffect(() => {
    setActive(-1);
  }, [value, focused]);

  function close() {
    setDismissed(true);
    setFocused(false);
  }

  async function pickHit(hit: PartnerSearchHit) {
    const pending = onSelectHit?.(hit);
    if (pending && typeof (pending as Promise<void>).then === "function") {
      setResolvingKey(hit.key);
      try {
        await pending;
      } finally {
        setResolvingKey(null);
      }
    }
    close();
  }

  function pick(entry: Entry) {
    if (entry.kind === "hit") {
      void pickHit(entry.hit);
      return;
    }
    if (entry.kind === "client") onSelect(entry.client);
    else if (entry.kind === "suggestion") onSelectSuggestion?.(entry.suggestion);
    else void onCreateNew({ name: query, email: "", taxNumber: "", zip: "", city: "", address: "" });
    close();
  }

  function handleKeyPress(event: { nativeEvent?: { key?: string }; preventDefault?: () => void }) {
    const key = event.nativeEvent?.key;
    if (!open || !key) return;
    if (key === "ArrowDown") {
      event.preventDefault?.();
      setActive((current) => (entries.length === 0 ? -1 : (current + 1) % entries.length));
    } else if (key === "ArrowUp") {
      event.preventDefault?.();
      setActive((current) => (entries.length === 0 ? -1 : (current <= 0 ? entries.length : current) - 1));
    } else if (key === "Home" && entries.length > 0) {
      event.preventDefault?.();
      setActive(0);
    } else if (key === "End" && entries.length > 0) {
      event.preventDefault?.();
      setActive(entries.length - 1);
    } else if (key === "Enter" && active >= 0 && entries[active]) {
      event.preventDefault?.();
      pick(entries[active]);
    } else if (key === "Escape") {
      setFocused(false);
    } else if (key === "Tab") {
      // Closes without picking; the browser moves focus on.
      setFocused(false);
    }
  }

  const rowClass = (index: number, tall = false) =>
    `${tall ? "min-h-14" : "min-h-11"} shrink-0 flex-row items-center gap-2 rounded-control px-2.5 py-2 data-[hover=true]:bg-neutral-wash ${
      active === index ? "bg-neutral-wash" : ""
    }`;

  const groupHeader = (id: string, title: string, note?: string) => (
    <Box className="flex-row items-baseline gap-2 px-2.5 pb-1 pt-1.5">
      <Text nativeID={id} className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-ink">
        {title}
      </Text>
      {note ? <Text className="text-xs text-muted-ink">{note}</Text> : null}
    </Box>
  );

  const nameLines = (name: string, hint?: string) => {
    const parts = highlightParts(name, query);
    return (
      <Box className="min-w-0 flex-1">
        <Text className="text-sm leading-5 text-ink">
          {parts.before}
          {parts.match ? <Text className="text-sm font-bold text-ink">{parts.match}</Text> : null}
          {parts.after}
        </Text>
        {hint ? <Text className="text-xs leading-4 text-muted-ink">{hint}</Text> : null}
      </Box>
    );
  };

  const suggestionRows = (list: PartnerSuggestion[]) =>
    list.map((suggestion, i) => {
      const { partner, usual } = suggestion;
      const hint = [
        partner.taxNumber,
        usual.currency,
        usual.paymentTermDays !== undefined
          ? t("invoices.composer.partnerSuggestionTerm", { days: usual.paymentTermDays })
          : undefined,
      ]
        .filter(Boolean)
        .join(" · ");
      return (
        <Pressable
          key={`${partner.clientId ?? "local"}-${i}`}
          nativeID={`composer-partner-option-${i}`}
          onPress={() => pick({ kind: "suggestion", key: `s-${i}`, suggestion })}
          role="option"
          aria-selected={active === i}
          accessibilityRole="button"
          accessibilityLabel={partner.name}
          testID={`composer-partner-suggestion-${i}`}
          className={rowClass(i)}
        >
          {nameLines(partner.name, hint)}
          {partner.city ? <Text className="shrink-0 text-xs text-muted-ink">{partner.city}</Text> : null}
        </Pressable>
      );
    });

  const clientRows = (list: Client[], offset: number) =>
    list.map((client, i) => (
      <Pressable
        key={client.id}
        nativeID={`composer-partner-option-${offset + i}`}
        onPress={() => {
          onSelect(client);
          close();
        }}
        role="option"
        aria-selected={active === offset + i}
        accessibilityRole="button"
        accessibilityLabel={client.name}
        testID={`composer-partner-option-${client.id}`}
        className={rowClass(offset + i)}
      >
        {nameLines(client.name, client.taxNumber || undefined)}
        {client.city ? <Text className="shrink-0 text-xs text-muted-ink">{client.city}</Text> : null}
      </Pressable>
    ));

  const hitRow = (hit: PartnerSearchHit) => {
    const index = indexOf(`h-${hit.key}`);
    const hidden = hit.addressHidden === true;
    const resolving = resolvingKey === hit.key;
    const hint = hidden
      ? [hit.taxNumber, hit.city].filter(Boolean).join(" · ")
      : [hit.taxNumber || t("invoices.composer.companyTaxNumberMissing"), hit.zipCode, hit.city].filter(Boolean).join(" · ");
    const lock = t("invoices.partnerSearch.addressAfterPick");
    return (
      <Pressable
        key={hit.key}
        nativeID={`composer-partner-option-${index}`}
        onPress={() => pick({ kind: "hit", key: `h-${hit.key}`, hit })}
        role="option"
        aria-selected={active === index}
        aria-busy={resolving}
        accessibilityRole="button"
        // The EV lock line is part of the accessible name.
        accessibilityLabel={hidden ? [hit.name, hit.city, lock].filter(Boolean).join(", ") : hit.name}
        testID={`composer-partner-hit-${hit.key}`}
        className={rowClass(index, true)}
      >
        <Box className="min-w-0 flex-1">
          <Text className="text-sm leading-5 text-ink">{hit.name}</Text>
          <Text className="text-xs leading-4 text-muted-ink">{hint}</Text>
          {hidden ? <Text className="text-xs leading-4 text-muted-ink">{lock}</Text> : null}
        </Box>
        {resolving ? <Spinner size="small" testID="composer-partner-hit-spinner" /> : null}
      </Pressable>
    );
  };

  const ownCount = offered.length + results.length;
  const remoteCount = visibleGroups.reduce((n, g) => n + g.hits.length, 0);
  const noResults = remoteEligible && remoteStatus === "ready" && ownCount + remoteCount === 0;
  const remoteMessage =
    remoteStatus === "rate_limited"
      ? t("invoices.partnerSearch.rateLimited", { seconds: retryAfterSeconds })
      : remoteStatus === "error"
        ? t("invoices.partnerSearch.remoteError")
        : null;

  // One polite live region: searching, the result count, "no results", the limit message.
  let announcement = "";
  if (showResults && remoteEligible) {
    if (remoteStatus === "loading") announcement = t("invoices.composer.companySearching");
    else if (remoteStatus === "rate_limited" || remoteStatus === "error") announcement = remoteMessage ?? "";
    else if (noResults) announcement = t("invoices.partnerSearch.noResultsTitle", { query });
    else if (remoteStatus === "ready") {
      const groupCount = visibleGroups.length + (ownCount > 0 ? 1 : 0);
      announcement = t("invoices.partnerSearch.announceResults", { count: ownCount + remoteCount, groups: groupCount });
    }
  }

  const newIndex = entries.length - 1;

  return (
    // @ts-expect-error — on web Box forwards the ref to its DOM node (the list anchors to it, below any error text).
    <Box ref={anchorRef} className="relative z-30" testID="composer-partner-picker">
      <Input data-invalid={Boolean(error)}>
        <InputField
          ref={inputRef as never}
          testID="composer-partner-search"
          // Chrome otherwise offers saved addresses here and its popup covers
          // our partner list (owner report 2026-12-03).
          autoComplete="off"
          importantForAutofill="no"
          accessibilityLabel={t("invoices.fields.partnerNameOrTax")}
          placeholder={t("invoices.composer.partnerSearchPlaceholder")}
          value={value}
          onChangeText={(text) => {
            setDismissed(false);
            setFocused(true);
            onChangeText(text);
          }}
          role="combobox"
          aria-expanded={open}
          aria-controls="composer-partner-results"
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `composer-partner-option-${active}` : undefined}
          onFocus={() => {
            setDismissed(false);
            setFocused(true);
            onSearchFocus?.();
          }}
          onBlur={() =>
            setTimeout(() => {
              setFocused(false);
              onSearchBlur?.();
            }, 120)
          }
          onKeyPress={handleKeyPress}
        />
      </Input>
      {error ? (
        <Text accessibilityRole="alert" className="mt-1 text-[13px] font-semibold text-err">
          {error}
        </Text>
      ) : null}

      <Box role="status" aria-live="polite" className="absolute h-px w-px overflow-hidden opacity-0">
        <Text>{open ? announcement : ""}</Text>
      </Box>

      <PartnerListOverlay open={open} anchorRef={anchorRef} id="composer-partner-results" testID="composer-partner-results">
        {showEmptyHint || showRecent ? (
          <>
            {showRecent ? (
              <>
                <Text className="px-2.5 pb-1 pt-1 text-xs font-semibold text-muted-ink">
                  {t("invoices.composer.recentPartners")}
                </Text>
                {offered.length > 0 ? suggestionRows(offered) : clientRows(recentClients, 0)}
              </>
            ) : null}
            <Box className="px-2.5 py-2" testID="composer-partner-hint">
              <Text className="text-xs leading-4 text-muted-ink">{t("invoices.partnerSearch.minCharsHint")}</Text>
              <Text className="text-xs leading-4 text-muted-ink">{t("invoices.partnerSearch.taxNumberHint")}</Text>
            </Box>
          </>
        ) : (
          <>
            {ownCount > 0 ? (
              <Box role="group" aria-labelledby="composer-partner-group-own">
                {groupHeader("composer-partner-group-own", t("invoices.partnerSearch.groupOwn"))}
                {suggestionRows(offered)}
                {clientRows(results, offered.length)}
              </Box>
            ) : null}

            {!remoteEligible ? (
              <Text className="px-2.5 py-2 text-xs leading-4 text-muted-ink" testID="composer-partner-more-chars">
                {t("invoices.partnerSearch.oneMoreChar", { count: MIN_REMOTE_CHARS - query.length })}
              </Text>
            ) : null}

            {visibleGroups.map((group) => {
              const keys = GROUP_KEYS[group.source];
              const headerId = `composer-partner-group-${group.source}`;
              return (
                <Box
                  key={group.source}
                  role="group"
                  aria-labelledby={headerId}
                  className="mt-1 border-t border-line pt-1"
                  testID={`composer-partner-group-${group.source}`}
                >
                  {groupHeader(headerId, t(keys.title), keys.note ? t(keys.note) : undefined)}
                  {group.hits.map(hitRow)}
                </Box>
              );
            })}

            {remoteEligible && remoteStatus === "loading" ? (
              <Box className="mt-1 gap-1 border-t border-line pt-2" aria-hidden>
                {Array.from({ length: SKELETON_ROWS }, (_, i) => (
                  <Box
                    key={i}
                    testID="composer-partner-skeleton"
                    className="h-14 animate-pulse rounded-control bg-neutral-wash"
                  />
                ))}
              </Box>
            ) : null}

            {remoteMessage ? (
              <Box className="mt-1 gap-1 border-t border-line px-2.5 py-2" testID="composer-partner-remote-message">
                <Text className="text-sm leading-5 text-muted-ink">{remoteMessage}</Text>
                {remoteStatus === "error" && onRetryRemote ? (
                  <Pressable
                    onPress={onRetryRemote}
                    accessibilityRole="button"
                    testID="composer-partner-retry"
                    className="min-h-11 justify-center self-start"
                  >
                    <Text className="text-sm font-semibold text-primary">{t("invoices.partnerSearch.retry")}</Text>
                  </Pressable>
                ) : null}
              </Box>
            ) : null}

            {noResults ? (
              <Box className="px-2.5 py-2" testID="composer-partner-no-results">
                <Text className="text-sm font-semibold leading-5 text-ink">
                  {t("invoices.partnerSearch.noResultsTitle", { query })}
                </Text>
                <Text className="text-xs leading-4 text-muted-ink">{t("invoices.partnerSearch.noResultsBody")}</Text>
              </Box>
            ) : null}

            <Pressable
              nativeID={`composer-partner-option-${newIndex}`}
              onPress={() => pick({ kind: "new", key: "new" })}
              role="option"
              aria-selected={active === newIndex}
              accessibilityRole="button"
              testID="composer-partner-new"
              className={`mt-1 min-h-12 border-t border-line ${rowClass(newIndex)}`}
            >
              <Text className="text-sm font-semibold text-primary">{t("composer.partnerNew", { name: query })}</Text>
            </Pressable>
          </>
        )}
      </PartnerListOverlay>
    </Box>
  );
}
