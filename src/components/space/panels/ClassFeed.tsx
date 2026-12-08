"use client";
import { useEffect } from "react";
import { fmtTime } from "@/lib/api";
import type { ClassCard, ClassGalaxy } from "@/lib/collaboration";
import { STAGE_NAME } from "@/lib/flora";
import { FlowerBody, FlowerDefs } from "@/components/art/Flower";
import { Markdown } from "@/components/ui/Markdown";

const visitUrl = (classId: string, userId: string) => `/visit?user=${userId}&class=${classId}`;

export function ClassFeed({ galaxy, cards, focusCardId }: { galaxy: ClassGalaxy; cards: ClassCard[]; focusCardId: string | null }) {
  const classmates = galaxy.planets.filter(planet => !planet.isMe);
  const shown = [...galaxy.planets.filter(planet => planet.isMe), ...classmates].slice(0, 6);
  useEffect(() => {
    if (!focusCardId) return;
    const target = document.getElementById(`class-card-${focusCardId}`);
    if (target instanceof HTMLDetailsElement) {
      target.open = true;
      target.scrollIntoView({ block: "center" });
      target.querySelector("summary")?.focus({ preventScroll: true });
    }
  }, [focusCardId]);

  return <>
    <div className="class-feed">
      <section aria-labelledby="class-progress-title">
        <h3 id="class-progress-title">同学的学习进度</h3>
        {classmates.length === 0 && <p className="empty">目前还没有同学在本班分享星球。</p>}
        {classmates.map(planet => <article key={planet.userId} aria-label={`${planet.displayName}的学习进度`} className="card class-feed-progress">
          <div className="row">
            <div className="grow">
              <h4>{planet.displayName}</h4>
              <p className="small muted">{planet.planetName}</p>
            </div>
            <a className="btn btn-quiet btn-sm" aria-label={`参观 ${planet.displayName} 的星球`} href={visitUrl(galaxy.class.id, planet.userId)}>参观星球</a>
          </div>
          {planet.plants === null ? <p className="small muted">本班可参观星球，学习阶段由本人保留。</p> :
            planet.plants.length === 0 ? <p className="small muted">暂无种下的知识点。</p> :
            <ul className="class-feed-stages" aria-label="当前知识点阶段">
              {planet.plants.map(plant => <li key={plant.id}><span>{plant.conceptName}</span><span className="class-feed-stage">{STAGE_NAME[plant.stage]}</span></li>)}
            </ul>}
        </article>)}
        {galaxy.hiddenCount > 0 && <p className="small muted">另有 {galaxy.hiddenCount} 位成员保留星球为私有。</p>}
      </section>
      <section aria-labelledby="class-results-title">
        <h3 id="class-results-title">本班学习成果</h3>
        {cards.length === 0 && <p className="empty">同学将学习卡或小组结题小结发布到本班后，正文会出现在这里。</p>}
        {cards.map((card, index) => <details key={card.cardId} id={`class-card-${card.cardId}`} className="card collab-card class-feed-result"
          open={index === 0 ? true : undefined}>
          <summary><strong>{card.title}</strong> <span className="small class-feed-version">v{card.versionNo}</span></summary>
          <p className="small muted">{card.author} · {card.conceptName} · {fmtTime(card.publishedAt)}</p>
          <Markdown text={card.body} />
        </details>)}
      </section>
    </div>
    <details className="collab-disclosure">
      <summary>浏览班级星图</summary>
      <svg className="galaxy-map" viewBox="-200 -120 400 240" role="group" aria-label={`${galaxy.class.name}班级星图`}>
        <ellipse cx={0} cy={0} rx={150} ry={65} fill="none" stroke="#B8ACD9" strokeOpacity={0.35} strokeDasharray="2 5" />
        <defs><radialGradient id="gx-shade" cx="35%" cy="30%"><stop offset="0%" stopColor="#fff" stopOpacity={0.35} /><stop offset="100%" stopColor="#101629" stopOpacity={0.5} /></radialGradient></defs>
        {shown.map((planet, i) => {
          const angle = i * Math.PI * 2 / shown.length - Math.PI / 2;
          const uid = `gx-${planet.userId}`;
          const star = <g transform={`translate(${Math.cos(angle) * 140} ${Math.sin(angle) * 61})`}>
            <circle r={planet.isMe ? 22 : 18} fill="#8fa587" /><circle r={planet.isMe ? 22 : 18} fill="url(#gx-shade)" />
            {planet.natalSpecies && planet.natalColor && <g transform="translate(0 -14) scale(0.32)"><FlowerDefs uid={uid} color={planet.natalColor} /><FlowerBody uid={uid} species={planet.natalSpecies} stage="bloom" withGround={false} /></g>}
            <text y={35} textAnchor="middle" fontSize={10} fill="#fff">{planet.displayName}{planet.isMe ? "（我）" : ""}</text>
          </g>;
          return planet.isMe ? <g key={planet.userId}>{star}</g> :
            <a key={planet.userId} aria-label={`参观 ${planet.displayName} 的星球`} href={visitUrl(galaxy.class.id, planet.userId)}>{star}</a>;
        })}
      </svg>
      {classmates.length > 5 && <p className="small muted">同学列表可参观本班所有已分享的星球。</p>}
    </details>
  </>;
}
