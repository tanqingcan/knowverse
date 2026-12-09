"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { ClassCard, ClassGalaxy, ClassMembership, PartnerMatch, StudyGroup } from "@/lib/collaboration";
import { useSpace } from "../context";
import { useConcepts } from "../hooks";
import { ClassFeed } from "./ClassFeed";
import { GroupDiscussion } from "./GroupDiscussion";

type Intent = { id: string; conceptName: string; direction: "seek" | "offer" };
type GroupData = { partners: PartnerMatch[]; intents: Intent[]; groups: StudyGroup[] };
type ClassViewData = { galaxy: ClassGalaxy; cards: ClassCard[]; discussion: GroupData | null };
const problem = (e: unknown) => e instanceof Error ? e.message : "请求失败，请重试";

export function GalaxyPanel() {
  const { panel, setPanelPatch, toast, readOnly } = useSpace();
  const [classes, setClasses] = useState<ClassMembership[] | null>(null);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const writing = useRef(false);
  const request = useRef(0);
  const load = useCallback(async () => {
    const token = ++request.current;
    try {
      const result = await api<ClassMembership[]>("/api/classes");
      if (token === request.current) { setClasses(result); setError(""); }
    } catch (e) { if (token === request.current) setError(problem(e)); }
  }, []);
  useEffect(() => { void load(); return () => { request.current++; }; }, [load]);
  const selected = classes?.find(c => c.id === panel.classId) ?? classes?.[0];

  async function enter(create: boolean) {
    if (readOnly || writing.current) return;
    writing.current = true; setPending(true);
    try {
      const result = await api<{ classId: string }>(create ? "/api/classes" : "/api/classes/join", {
        body: create ? { name: name.trim() } : { code: code.trim() },
      });
      if (create) setName(""); else setCode("");
      await load();
      setPanelPatch({ classId: result.classId });
      toast(create ? "班级已创建，可以复制邀请码" : "已加入班级");
    } catch (e) { toast(problem(e), "error"); }
    finally { writing.current = false; setPending(false); }
  }

  return <div className="panel-body class-workspace">
    {error && <p role="alert" className="note">{error} <button className="btn btn-quiet btn-sm" onClick={load}>重试班级列表</button></p>}
    {!classes && !error && <p className="muted">正在加载班级…</p>}
    {classes && <>
      {classes.length > 0 && <nav className="row section" aria-label="我的班级">
        {classes.map(c => <button type="button" className={`chip ${c.id === selected?.id ? "mist" : ""}`} key={c.id}
          aria-pressed={c.id === selected?.id} onClick={() => setPanelPatch({ classId: c.id })}>{c.name} · {c.members} 人</button>)}
      </nav>}
      <details key={classes.length === 0 ? "first" : "more"} open={classes.length === 0 ? true : undefined} className="collab-enroll section">
        <summary>加入或创建班级</summary>
        <form className="row" onSubmit={e => { e.preventDefault(); void enter(false); }}>
          <label className="field grow"><span>班级邀请码</span><input className="input" value={code} maxLength={40} onChange={e => setCode(e.target.value)} /></label>
          <button className="btn btn-ghost btn-sm" disabled={readOnly || pending || !code.trim()}>加入班级</button>
        </form>
        <form className="row" onSubmit={e => { e.preventDefault(); void enter(true); }}>
          <label className="field grow"><span>新班级名称</span><input className="input" value={name} maxLength={40} onChange={e => setName(e.target.value)} /></label>
          <button className="btn btn-ghost btn-sm" disabled={readOnly || pending || !name.trim()}>创建班级</button>
        </form>
      </details>
      {selected && <ClassView key={selected.id} me={selected} refreshClasses={load} />}
    </>}
  </div>;
}

function ClassView({ me, refreshClasses }: { me: ClassMembership; refreshClasses: () => Promise<void> }) {
  const { toast, readOnly } = useSpace(), { concepts } = useConcepts();
  const [data, setData] = useState<ClassViewData | null>(null);
  const [view, setView] = useState<"feed" | "groups">("feed");
  const [focusCardId, setFocusCardId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false), [pending, setPending] = useState(false);
  const active = useRef(false), writing = useRef(false), inFlight = useRef<AbortController | null>(null);
  const [conceptId, setConceptId] = useState(""), [direction, setDirection] = useState("seek");
  const [groupForm, setGroupForm] = useState({ conceptId: "", title: "", capacity: 2 });
  const groupTitle = useRef<HTMLInputElement>(null);
  const id = me.id;
  const reload = useCallback(async () => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller; setReading(true);
    const opts = { signal: controller.signal }, base = `/api/classes/${id}`;
    try {
      const detail = view === "groups" ? Promise.all([
        api<PartnerMatch[]>(base+"/partners", opts), api<Intent[]>(base+"/intents", opts), api<StudyGroup[]>(base+"/groups", opts),
      ]).then(([partners, intents, groups]) => ({ partners, intents, groups })) : null;
      const [galaxy, cards, discussion] = await Promise.all([
        api<ClassGalaxy>(base, opts), api<ClassCard[]>(base+"/cards", opts), detail,
      ]);
      if (!controller.signal.aborted) { setData({ galaxy, cards, discussion }); setError(""); }
    } catch (e) {
      if (!controller.signal.aborted) {
        if (e instanceof ApiError && [401, 403, 404].includes(e.status)) setData(null);
        setError(problem(e));
      }
    } finally { if (!controller.signal.aborted) setReading(false); }
  }, [id, view]);
  const refresh = useCallback(() => Promise.all([reload(), refreshClasses()]), [reload, refreshClasses]);
  useEffect(() => {
    active.current = true; void reload();
    let frame = 0;
    const onFocus = () => {
      if (document.visibilityState !== "visible") return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { void refresh(); });
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      active.current = false; inFlight.current?.abort(); cancelAnimationFrame(frame);
      window.removeEventListener("focus", onFocus); document.removeEventListener("visibilitychange", onFocus);
    };
  }, [reload, refresh]);

  async function run(action: () => Promise<void>, success?: string) {
    if (writing.current) return;
    writing.current = true; setPending(true);
    try { await action(); if (active.current && success) toast(success); }
    catch (e) { if (active.current) toast(problem(e), "error"); }
    finally {
      if (active.current) { await reload(); setPending(false); }
      writing.current = false;
    }
  }
  function share(key: "sharePlanet" | "shareStages" | "openToPartner", value: boolean) {
    void run(async () => { await api(`/api/classes/${id}/sharing`, { body: { [key]: value } }); await refreshClasses(); });
  }
  async function copyCode() {
    try { await navigator.clipboard.writeText(me.joinCode); toast("已复制班级邀请码"); }
    catch { toast(`班级邀请码为 ${me.joinCode}，可选中文字复制`); }
  }
  function readCard(cardId: string) {
    setFocusCardId(cardId);
    setView("feed");
  }
  const discussion = data?.discussion;
  const options = concepts.map(c => <option key={c.id} value={c.id}>{c.name} · {c.subjectName}</option>);
  return <>
    <div className="row collab-toolbar">
      <span className="grow">邀请码 <strong>{me.joinCode}</strong></span>
      <button className="btn btn-quiet btn-sm" onClick={copyCode}>复制邀请码</button>
      <button className="btn btn-ghost btn-sm" onClick={() => void refresh()} disabled={reading || pending}>刷新班级</button>
    </div>
    <nav className="class-feed-nav row" aria-label="班级页面">
      <button type="button" className="btn btn-sm" aria-pressed={view === "feed"} disabled={pending}
        onClick={() => { setFocusCardId(null); setView("feed"); }}>宇宙流</button>
      <button type="button" className="btn btn-sm" aria-pressed={view === "groups"} disabled={pending}
        onClick={() => setView("groups")}>小组共学</button>
    </nav>
    {error && <p role="alert" className="note">{error}</p>}
    {!data && !error && <p className="muted">正在加载本班共学记录…</p>}
    {data && <>
      <details className="collab-disclosure section">
        <summary>我在本班的分享设置</summary>
        <label className="row small"><input type="checkbox" checked={me.sharePlanet} disabled={readOnly || pending} onChange={e => share("sharePlanet", e.target.checked)} />在本班公开星球与本命花</label>
        <label className="row small"><input type="checkbox" checked={me.shareStages} disabled={readOnly || pending || !me.sharePlanet} onChange={e => share("shareStages", e.target.checked)} />随星球分享植物的成长阶段</label>
        <label className="row small"><input type="checkbox" checked={me.openToPartner} disabled={readOnly || pending} onChange={e => share("openToPartner", e.target.checked)} />参与本班学习伙伴匹配</label>
      </details>
      {view === "feed" && <ClassFeed galaxy={data.galaxy} cards={data.cards} focusCardId={focusCardId} />}
      {view === "groups" && !discussion && !error && <p className="muted">正在加载共学小组…</p>}
      {view === "groups" && discussion && <>
      <section className="section">
        <h3>公开学习意愿</h3>
        <div className="row">{discussion.intents.map(x => <span key={x.id} className={`chip ${x.direction === "seek" ? "rose" : "sage"}`}>
          {x.direction === "seek" ? "想获得帮助" : "可以帮助"} · {x.conceptName}
          <button disabled={readOnly || pending} aria-label={`撤回${x.conceptName}的${x.direction === "seek" ? "求助" : "辅导"}意愿`}
            onClick={() => run(async () => { await api(`/api/intents/${x.id}`, { method: "DELETE" }); })}>✕</button>
        </span>)}</div>
        <form className="row collab-inline" onSubmit={e => { e.preventDefault(); void run(async () => {
          await api(`/api/classes/${id}/intents`, { body: { direction, conceptId } }); setConceptId("");
        }, "学习意愿已保存"); }}>
          <select className="select" aria-label="意愿方向" value={direction} onChange={e => setDirection(e.target.value)}><option value="seek">想获得帮助</option><option value="offer">可以帮助</option></select>
          <select className="select grow" aria-label="意愿知识点" value={conceptId} onChange={e => setConceptId(e.target.value)}><option value="">选择知识点</option>{options}</select>
          <button className="btn btn-ghost btn-sm" disabled={readOnly || !conceptId || pending}>保存意愿</button>
        </form>
      </section>
      <section className="section"><h3>互补学习伙伴</h3>
        {!me.openToPartner && <p className="small muted">在分享设置中开启匹配后，可按本班同学的互补意愿寻找伙伴。</p>}
        {me.openToPartner && !discussion.partners.length && <p className="small muted">同一知识点上，一个人求助、另一个人愿意辅导时，这里就会显示匹配理由。</p>}
        {discussion.partners.map(p => {
          const group = discussion.groups.find(g => g.creatorId === p.userId && g.conceptId === p.topicId && g.status === "open" && (g.joined || g.memberCount < g.capacity));
          return <div className="card" key={p.userId}>
            <div className="row"><strong className="grow">{p.displayName}</strong>{p.mutual && <span className="chip gold">双向互补</span>}<span className="small">{p.score} 个知识点</span></div>
            <p className="small">{p.why}</p>
            {group ? <button className="btn btn-quiet btn-sm" onClick={() => document.getElementById(`study-group-${group.id}`)?.focus()}>查看「{group.title}」</button> :
              <button className="btn btn-quiet btn-sm" onClick={() => { setGroupForm({ conceptId: p.topicId, title: `${p.topicName}互学`, capacity: 2 }); groupTitle.current?.focus(); }}>围绕「{p.topicName}」发起小组</button>}
          </div>;
        })}
      </section>
      <section className="section"><h3>共学小组</h3>
        <p className="small muted">本班成员可以阅读讨论，加入小组后可以提问、讲解和复核。</p>
        {discussion.groups.map(group => <GroupDiscussion key={group.id} group={group} pending={pending} run={run}
          result={data.cards.find(card => card.cardId === group.resultCardId)} readCard={readCard} />)}
        <form className="collab-new-group card" onSubmit={e => { e.preventDefault(); void run(async () => {
          await api(`/api/classes/${id}/groups`, { body: groupForm }); setGroupForm({ conceptId: "", title: "", capacity: 2 });
        }, "共学小组已创建，本班同学可以加入"); }}>
          <h4>发起小组</h4>
          <div className="row">
            <label className="field grow"><span id="new-group-topic-label">小组知识点</span><select className="select" aria-labelledby="new-group-topic-label" value={groupForm.conceptId} onChange={e => setGroupForm({ ...groupForm, conceptId: e.target.value })}><option value="">选择知识点</option>{options}</select></label>
            <label className="field"><span id="new-group-capacity-label">小组名额</span><select className="select" aria-labelledby="new-group-capacity-label" value={groupForm.capacity} onChange={e => setGroupForm({ ...groupForm, capacity: Number(e.target.value) })}>{[2,3,4,5,6].map(n => <option key={n} value={n}>{n} 人</option>)}</select></label>
          </div>
          <div className="row"><label className="field grow"><span>小组名称</span><input className="input" maxLength={60} ref={groupTitle} value={groupForm.title} onChange={e => setGroupForm({ ...groupForm, title: e.target.value })} /></label>
            <button className="btn btn-primary btn-sm" disabled={readOnly || pending || !groupForm.conceptId || !groupForm.title.trim()}>创建共学小组</button></div>
        </form>
      </section>
      </>}
    </>}
  </>;
}
