import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Share, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { fieldsOf, SPACE_TEXT, toCsv, totals, type SpaceRow, type SpaceSummary, type SpaceTab, type StudyCard } from "@/lib/spaceText";
import { api } from "~/lib/api";
import { useLang, useT } from "~/lib/i18n";
import { track } from "~/lib/track";
import { saveFile } from "~/native/files";
import { haptic } from "~/native/haptics";
import { Button, IconButton } from "~/ui/Button";
import { Icon } from "~/ui/Icon";
import { Press } from "~/ui/Press";
import { Screen, Section } from "~/ui/Screen";
import { Txt } from "~/ui/Txt";
import { radius, useColors } from "~/ui/theme";

const space = <T,>(body: Record<string, unknown>) => api<T>("/api/space", body);
const TABS: SpaceTab[] = ["records", "cards", "pages"];

/** What the user keeps with Zamil: records, study cards, published pages (same data as the website). */
export default function Space() {
  const p = useLocalSearchParams<{ tab?: SpaceTab; id?: string }>();
  const c = useColors();
  const t = useT();
  const lang = useLang();
  const s = SPACE_TEXT[lang];
  const [tab, setTab] = useState<SpaceTab>(p.tab ?? "records");
  const [data, setData] = useState<SpaceSummary | null>(null);
  const [error, setError] = useState(false);
  const [list, setList] = useState<string | null>(p.tab === "records" ? (p.id ?? null) : null);
  const [study, setStudy] = useState<{ id: string; all: boolean } | null>(p.tab === "cards" && p.id ? { id: p.id, all: false } : null);

  const load = useCallback(async () => {
    try {
      setData(await space<SpaceSummary>({ do: "summary" }));
      setError(false);
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => {
    track("view_space");
    void load();
  }, [load]);

  const sure = (text: string, body: Record<string, unknown>) =>
    Alert.alert(text, undefined, [
      { text: s.cancel, style: "cancel" },
      { text: s.del, style: "destructive", onPress: () => void space(body).then(load, () => setError(true)) },
    ]);

  if (list !== null) return <Records list={list} onBack={() => { setList(null); void load(); }} />;
  if (study) return <Review deck={study.id} all={study.all} onBack={() => { setStudy(null); void load(); }} />;

  const empty = (title: string, hint: string) => (
    <View style={{ paddingVertical: 48, alignItems: "center", gap: 6 }}>
      <Txt size={16} weight={600}>{title}</Txt>
      <Txt size={14} muted style={{ textAlign: "center", maxWidth: 320 }}>{hint}</Txt>
    </View>
  );
  const box = { borderWidth: 1, borderColor: c.border, borderRadius: radius.xl, padding: 14, gap: 4 } as const;

  return (
    <Screen title={t("spaceNav")}>
      <View style={{ flexDirection: "row", gap: 4, padding: 4, borderRadius: 999, backgroundColor: c.surface2 }}>
        {TABS.map((k) => (
          <Press key={k} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityState={{ selected: tab === k }} style={{ flex: 1, minHeight: 42, borderRadius: 999, alignItems: "center", justifyContent: "center", backgroundColor: tab === k ? c.bg : "transparent" }}>
            <Txt size={13.5} weight={600} muted={tab !== k} numberOfLines={1}>{s.tabs[k]}</Txt>
          </Press>
        ))}
      </View>
      {error ? <Txt size={14} color={c.danger}>{s.err}</Txt> : null}
      {!data && !error ? <ActivityIndicator color={c.text} style={{ marginTop: 40 }} /> : null}

      {data && tab === "records" ? (
        data.lists.length ? (
          data.lists.map((l) => (
            <Press key={l.name} onPress={() => setList(l.name)} scaleTo={0.98} style={{ ...box, flexDirection: "row", alignItems: "center", gap: 12 }}>
              <Icon name="list" size={19} color={c.text} />
              <View style={{ flex: 1 }}>
                <Txt size={15} weight={600} numberOfLines={1}>{l.name}</Txt>
                <Txt size={13} muted>{s.entries.replace("{n}", String(l.n)).replace("{d}", l.last)}</Txt>
              </View>
              <Icon name={lang === "ar" ? "chevron-left" : "chevron-right"} size={16} color={c.muted} />
            </Press>
          ))
        ) : (
          empty(s.noRecords, s.recordsHint)
        )
      ) : null}

      {data && tab === "cards"
        ? data.decks.length
          ? data.decks.map((d) => (
              <View key={d.id} style={box}>
                <Txt size={15} weight={600}>{d.name}</Txt>
                <Txt size={13} muted>{`${s.cards.replace("{n}", String(d.cards))} · ${d.due ? s.due.replace("{n}", String(d.due)) : s.none}`}</Txt>
                <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
                  <Button label={d.due ? s.review : s.again} variant={d.due ? "solid" : "outline"} onPress={() => setStudy({ id: d.id, all: d.due === 0 })} />
                  <Button label={s.del} variant="outline" onPress={() => sure(s.deckSure, { do: "deck_delete", id: d.id })} />
                </View>
              </View>
            ))
          : empty(s.noCards, s.cardsHint)
        : null}

      {data && tab === "pages"
        ? data.pages.length
          ? data.pages.map((x) => {
              const url = `${data.site}/p/${x.id}`;
              return (
                <View key={x.id} style={box}>
                  <Txt size={15} weight={600}>{x.title}</Txt>
                  <Txt size={13} muted={!x.hidden} color={x.hidden ? c.danger : undefined}>{x.hidden ? s.hidden : s.views.replace("{n}", String(x.views))}</Txt>
                  <View style={{ flexDirection: "row", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                    <Button label={t("share")} onPress={() => void Share.share({ message: url })} />
                    <Button label={s.open} variant="outline" onPress={() => void WebBrowser.openBrowserAsync(url)} />
                    <Button label={s.del} variant="outline" onPress={() => sure(s.pageSure, { do: "page_delete", id: x.id })} />
                  </View>
                </View>
              );
            })
          : empty(s.noPages, s.pagesHint)
        : null}
    </Screen>
  );
}

function Back({ title, onBack }: { title: string; onBack: () => void }) {
  const lang = useLang();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <IconButton name={lang === "ar" ? "chevron-right" : "chevron-left"} label={SPACE_TEXT[lang].back} onPress={onBack} />
      <Txt size={18} weight={700} numberOfLines={1} style={{ flex: 1 }}>{title}</Txt>
    </View>
  );
}

const n = (x: number) => String(x).replace(/\B(?=(\d{3})+(?!\d)(?=\.|$))/g, ",");

function Records({ list, onBack }: { list: string; onBack: () => void }) {
  const c = useColors();
  const t = useT();
  const lang = useLang();
  const s = SPACE_TEXT[lang];
  const [rows, setRows] = useState<SpaceRow[] | null>(null);
  const [error, setError] = useState(false);
  const [shown, setShown] = useState(60);
  useEffect(() => {
    space<SpaceRow[]>({ do: "rec_rows", list }).then(setRows, () => setError(true));
  }, [list]);
  const fields = fieldsOf(rows ?? []);
  const d = new Date();
  const sums = totals(rows ?? [], fields, `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`).slice(0, 2);
  const csv = () => {
    const text = toCsv(rows ?? [], fields, s.date);
    void saveFile({ name: `${list}.csv`, mime: "text/csv", size: text.length, base64: btoa(unescape(encodeURIComponent(text))) });
  };
  return (
    <Screen title={t("spaceNav")}>
      <Back title={list} onBack={onBack} />
      {error ? <Txt size={14} color={c.danger}>{s.err}</Txt> : null}
      {!rows && !error ? <ActivityIndicator color={c.text} /> : null}
      {sums.map((x) => (
        <View key={x.field} style={{ flexDirection: "row", gap: 10 }}>
          {([[s.month, x.month], [s.all, x.all]] as const).map(([label, v]) => (
            <View key={label} style={{ flex: 1, borderWidth: 1, borderColor: c.border, borderRadius: radius.xl, padding: 14 }}>
              <Txt size={13} muted numberOfLines={1}>{`${x.field} · ${label}`}</Txt>
              <Txt size={21} weight={700}>{n(v)}</Txt>
            </View>
          ))}
        </View>
      ))}
      {rows?.length ? (
        <>
          <Section>
            {rows.slice(0, shown).map((r, i) => (
              <View key={r.id} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderColor: c.border }}>
                <View style={{ flex: 1 }}>
                  <Txt size={15} weight={500}>{fields.filter((f) => r.data[f] !== undefined).map((f) => (typeof r.data[f] === "number" ? n(r.data[f]) : r.data[f])).join(" · ")}</Txt>
                  <Txt size={12.5} muted>{r.at}</Txt>
                </View>
                <IconButton
                  name="trash"
                  label={s.del}
                  size={38}
                  color={c.muted}
                  onPress={() => {
                    setRows(rows.filter((x) => x.id !== r.id));
                    void space({ do: "rec_delete", ids: [r.id] }).catch(() => {
                      setRows(rows);
                      setError(true);
                    });
                  }}
                />
              </View>
            ))}
          </Section>
          {rows.length > shown ? <Button label={`+${rows.length - shown}`} variant="outline" onPress={() => setShown(shown + 100)} /> : null}
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            <Button label={s.export} variant="outline" onPress={csv} />
            <Button
              label={s.drop}
              variant="danger"
              onPress={() =>
                Alert.alert(s.drop, s.dropSure, [
                  { text: s.cancel, style: "cancel" },
                  { text: s.del, style: "destructive", onPress: () => void space({ do: "rec_drop", list }).then(onBack, () => setError(true)) },
                ])
              }
            />
          </View>
        </>
      ) : rows ? (
        <Txt size={15} weight={600} style={{ textAlign: "center", marginTop: 32 }}>{s.noRecords}</Txt>
      ) : null}
    </Screen>
  );
}

function Review({ deck, all, onBack }: { deck: string; all: boolean; onBack: () => void }) {
  const c = useColors();
  const t = useT();
  const lang = useLang();
  const s = SPACE_TEXT[lang];
  const [queue, setQueue] = useState<StudyCard[] | null>(null);
  const [total, setTotal] = useState(0);
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    space<StudyCard[]>({ do: "cards", id: deck, all }).then(
      (r) => {
        setQueue(r);
        setTotal(r.length);
        setName(r[0]?.deck ?? "");
      },
      () => setError(true),
    );
  }, [deck, all]);
  const card = queue?.[0];
  const grade = (g: 0 | 1 | 2) => {
    if (!card || !queue) return;
    haptic.select();
    void space({ do: "review", id: card.id, grade: g }).catch(() => setError(true));
    // A forgotten card comes round again before the end.
    setQueue(g === 0 ? [...queue.slice(1), card] : queue.slice(1));
    setOpen(false);
  };
  return (
    <Screen title={t("spaceNav")}>
      <Back title={name} onBack={onBack} />
      {total ? (
        <View style={{ height: 6, borderRadius: 3, backgroundColor: c.surface2, overflow: "hidden" }}>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: c.text, width: `${((total - (queue?.length ?? 0)) / total) * 100}%` }} />
        </View>
      ) : null}
      {error ? <Txt size={14} color={c.danger}>{s.err}</Txt> : null}
      {!queue && !error ? <ActivityIndicator color={c.text} /> : null}
      {card ? (
        <>
          <View style={{ minHeight: 300, borderWidth: 1, borderColor: c.border, borderRadius: 28, padding: 22, gap: 18, justifyContent: "center" }}>
            <Txt size={20} weight={700} style={{ textAlign: "center" }}>{card.q}</Txt>
            {open ? (
              <View style={{ borderTopWidth: 1, borderColor: c.border, paddingTop: 18 }}>
                <Txt size={17} style={{ textAlign: "center" }}>{card.a}</Txt>
              </View>
            ) : null}
          </View>
          {open ? (
            <View style={{ flexDirection: "row", gap: 8 }}>
              {([[0, s.forgot], [1, s.hard], [2, s.knew]] as const).map(([g, label]) => (
                <Press key={g} onPress={() => grade(g)} accessibilityRole="button" style={{ flex: 1, minHeight: 56, borderRadius: 18, borderWidth: 1, borderColor: g === 2 ? c.invBg : c.borderStrong, backgroundColor: g === 2 ? c.invBg : "transparent", alignItems: "center", justifyContent: "center" }}>
                  <Txt size={15} weight={700} color={g === 2 ? c.invText : c.text}>{label}</Txt>
                </Press>
              ))}
            </View>
          ) : (
            <Button label={s.show} full onPress={() => setOpen(true)} />
          )}
        </>
      ) : queue ? (
        <View style={{ paddingVertical: 60, alignItems: "center", gap: 10 }}>
          <Txt size={20} weight={700}>{total ? s.done : s.none}</Txt>
          <Txt size={14} muted style={{ textAlign: "center" }}>{s.doneHint}</Txt>
          <Button label={s.back} variant="outline" onPress={onBack} />
        </View>
      ) : null}
    </Screen>
  );
}
