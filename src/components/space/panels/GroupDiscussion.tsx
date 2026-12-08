"use client";
import { useRef, useState } from "react";
import { api, fmtTime } from "@/lib/api";
import type { ClassCard, ContributionKind, StudyGroup } from "@/lib/collaboration";
import { useSpace, type GrowthEvent } from "../context";

const kindNames: Record<ContributionKind, string> = { question: "提问", explanation: "讲解", review: "复核" };
type Props = {
  group: StudyGroup; result?: ClassCard; pending: boolean;
  run: (action: () => Promise<void>, success?: string) => Promise<void>;
  readCard: (cardId: string) => void;
};

function makeEntryId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const h = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join("-");
}

export function GroupDiscussion({ group, result, pending, run, readCard }: Props) {
  const { onGrowth, readOnly } = useSpace();
  const [kind, setKind] = useState<ContributionKind>("explanation");
  const [content, setContent] = useState("");
  const [summary, setSummary] = useState("");
  const lastSend = useRef<{ entryId: string; kind: ContributionKind; content: string } | null>(null);
  const closed = group.status === "closed";
  const full = group.memberCount >= group.capacity;

  async function contribute() {
    const body = content.trim();
    if (!body) return;
    if (!lastSend.current || lastSend.current.kind !== kind || lastSend.current.content !== body) {
      lastSend.current = { entryId: makeEntryId(), kind, content: body };
    }
    const response = await api<{ growth: GrowthEvent[] }>(`/api/groups/${group.id}/contributions`, { body: lastSend.current });
    setContent("");
    lastSend.current = null;
    onGrowth(response.growth);
  }

  return (
    <article className="card collab-group" id={`study-group-${group.id}`} aria-label={group.title} tabIndex={-1}>
      <div className="row">
        <h4 className="grow">{group.title}</h4>
        <span className={`chip ${closed ? "mist" : full ? "gold" : "sage"}`}>
          {closed ? "已结题" : full ? "已满员" : "可加入"} · {group.memberCount}/{group.capacity} 人
        </span>
      </div>
      <p className="small muted">{group.conceptName} · 发起人 {group.creator}{group.joined ? " · 我已加入" : ""}</p>
      {!group.joined && !closed && <button className="btn btn-ghost btn-sm" disabled={readOnly || pending || full}
        onClick={() => run(async () => { await api(`/api/groups/${group.id}/join`, { method: "POST" }); }, "已加入共学小组")}>
        {full ? "名额已满" : "加入小组"}
      </button>}
      {group.contributions.length > 0 && <ol className="collab-discussion" aria-label="小组讨论">
        {group.contributions.map((entry) => <li key={entry.id}>
          <div className="row small"><strong>{entry.displayName}</strong><span className="collab-kind">{kindNames[entry.kind]}</span>
            <time className="muted" dateTime={entry.at}>{fmtTime(entry.at)}</time></div>
          <p>{entry.content}</p>
        </li>)}
      </ol>}
      {group.joined && !closed && <form className="collab-compose" onSubmit={(event) => { event.preventDefault(); void run(contribute, "贡献已保存"); }}>
        <label className="field"><span id={`entry-kind-${group.id}`}>贡献类型</span>
          <select className="select" aria-labelledby={`entry-kind-${group.id}`} value={kind} disabled={pending} onChange={(e) => setKind(e.target.value as ContributionKind)}>
            <option value="question">提问</option><option value="explanation">讲解</option><option value="review">复核</option>
          </select>
        </label>
        <label className="field grow"><span>讨论内容</span>
          <textarea className="textarea" rows={2} maxLength={2000} value={content} disabled={pending} onChange={(e) => setContent(e.target.value)} />
        </label>
        <button className="btn btn-ghost btn-sm" disabled={readOnly || pending || !content.trim()}>提交贡献</button>
      </form>}
      {group.isCreator && !closed && <details className="collab-finish">
        <summary>整理小结并结题</summary>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void run(async () => {
          await api(`/api/groups/${group.id}/finish`, { body: { summary } });
          setSummary("");
        }, "小组已结题，成果学习卡已发布到本班"); }}>
          <label className="field"><span>共学小结</span>
            <textarea className="textarea" rows={4} maxLength={8000} value={summary} disabled={pending}
              placeholder="写下全组核对过的结论" onChange={(e) => setSummary(e.target.value)} />
          </label>
          <p className="small muted">发布后讨论归档。你可以在“学习卡”修订小结或撤下本班公开版本。</p>
          <div><button className="btn btn-primary btn-sm" disabled={readOnly || pending || !summary.trim()}>发布到本班并结题</button></div>
        </form>
      </details>}
      {closed && result && <button className="btn btn-soft btn-sm" onClick={() => readCard(result.cardId)}>阅读本组成果 v{result.versionNo}</button>}
      {closed && !result && <p className="small muted">{group.resultCardId ? "本组成果当前未在本班公开。" : "讨论已归档。"}</p>}
    </article>
  );
}
