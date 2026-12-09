"use client";

import { useState } from "react";
import { api } from "@/lib/api";

export function ClassroomEntry({ openVisit = false, readOnly = false }: { openVisit?: boolean; readOnly?: boolean }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function enter() {
    setPending(true);
    setError("");
    try {
      const code = location.hash.slice(1);
      const { href } = await api<{ href: string }>("/api/auth/classroom", { body: { code } });
      location.replace(href);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "连接失败，请重试");
      setPending(false);
    }
  }

  return <main className="intro intro-landing classroom-entry">
    <div className="intro-art" aria-hidden="true" />
    <div className="intro-shade" aria-hidden="true" />
    <header className="intro-nav">
      <div className="intro-brand"><div><b>知屿</b><small>KNOWVERSE</small></div></div>
      <span className="intro-nav-line" aria-hidden="true" />
    </header>
    <div className="intro-copy">
      <h1 className="q">{readOnly ? "在自己的星球，种下整个宇宙。" : "逛一逛班级星球"}</h1>
      <p className="intro-lede">{readOnly
        ? "浏览星球花园、课程资料和班级成果，也可以在练习里试写 SQL。"
        : <>参观同学的花园，翻阅他们的学习成果。<br />你也有一颗自己的星球，可以继续提问、查资料和做练习。</>}</p>
      <div className="intro-actions">
        <button className="btn-ornate is-primary" onClick={enter} disabled={pending}>
          {pending ? "正在打开星球…" : readOnly ? "游客进入" : openVisit ? "游客进入星球" : "进入知屿"}<span aria-hidden="true">→</span>
        </button>
      </div>
      {error && <p className="classroom-error" role="alert">{error}</p>}
    </div>
  </main>;
}
