"use client";
/**
 * 参观模式（只读）：展示一位同学的星球与装饰，不能编辑。
 * 通过 /visit?user=<userId> 拉取真实数据（GET /api/planets/[userId]），
 * 只显示对方 share_planet / share_stages 打开的内容；WebGL 失败时降级为 2D 绘本（StaticGarden）。
 * 创造模式布局：展示对方「已发布」的布局（只读），未发布不展示。
 */
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { api } from "@/lib/api";
import { fromLayoutItem } from "@/lib/layout-api";
import { STAGE_NAME } from "@/lib/flora";
import { Sky } from "@/components/ui/Sky";
import { useWebGL } from "@/components/world/useWebGL";
import type { WorldPlant } from "@/components/world/layout";
import type { PublicPlanet } from "@/server/planets";

const GardenWorld = dynamic(() => import("@/components/world/GardenWorld").then((m) => m.GardenWorld), { ssr: false, loading: () => null });
const StaticGarden = dynamic(() => import("@/components/world/StaticGarden").then((m) => m.StaticGarden), { ssr: false, loading: () => null });

export default function VisitPage() {
  const [userId, setUserId] = useState<string | null>(null);
  const [classId, setClassId] = useState<string | null>(null);
  const [data, setData] = useState<PublicPlanet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<"auto" | "3d" | "2d">("auto");
  const [selected, setSelected] = useState<string | null>(null);
  const webgl = useWebGL(view);
  const illustrated = !webgl || failed;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setUserId(params.get("user"));
    setClassId(params.get("class"));
  }, []);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    setError(null);
    setData(null);
    api<PublicPlanet>(`/api/planets/${encodeURIComponent(userId)}${classId ? "?class=" + encodeURIComponent(classId) : ""}`)
      .then((d) => { if (alive) setData(d); })
      .catch((e: unknown) => { if (alive) setError(e instanceof Error ? e.message : "加载失败"); });
    return () => { alive = false; };
  }, [userId, classId]);

  const scenePlants: WorldPlant[] = (data?.plants ?? []).map((p) => ({
    id: p.id,
    conceptName: p.conceptName,
    species: p.species,
    color: p.color,
    stage: p.stage as WorldPlant["stage"],
    isNatal: p.isNatal,
    nickname: p.nickname,
    gardenIndex: data?.gardens.findIndex((g) => g.id === p.gardenId) ?? 0,
  }));
  const gardens = (data?.gardens ?? []).map((g) => ({ name: g.name }));
  const planetName = data?.planetName ?? (data ? `${data.displayName}的星球` : "");
  const displayName = data?.displayName ?? "";
  // 参观只读：对方已发布的创造模式布局
  const visitDecor = (data?.decor ?? []).map((item, index) =>
    fromLayoutItem({ ...item, instanceId: item.instanceId ?? `visit-${index}` }));
  const switchView = (mode: "3d" | "2d") => { setFailed(false); setView(mode); };

  return (
    <div className="app is-garden visit-app">
      <Sky />
      <header className="topnav">
        <div className="brand" aria-label="知屿 KNOWVERSE">知屿<small>KNOWVERSE</small></div>
        <div className="nav-right">
          <Link className="btn btn-quiet btn-sm" href={classId ? `/space?p=galaxy&class=${encodeURIComponent(classId)}` : "/space?p=galaxy"}>返回班级共学</Link>
          <Link className="btn btn-soft btn-sm" href="/space">回到我的星球</Link>
        </div>
      </header>
      <main className="visit-content" aria-label="星球参观">
        {error ? <p className="empty" role="alert">{error}</p> : !data ? <p className="empty" role="status">正在打开星球…</p> : <>
          <div className="visit-heading">
            <div>
              <p className="visit-note">正在参观 {displayName} · 只读</p>
              <h1>{planetName}</h1>
            </div>
            <div className="visit-views" role="group" aria-label="星球视图">
              <button type="button" aria-pressed={!illustrated} onClick={() => switchView("3d")}>3D</button>
              <button type="button" aria-pressed={illustrated} onClick={() => switchView("2d")}>绘本</button>
            </div>
          </div>
          <div className="visit-grid">
            <section className={`visit-world${illustrated ? " is-illustrated" : ""}`} aria-label={`${planetName}的花园`}>
              {illustrated ? (
                <StaticGarden plants={scenePlants} gardens={gardens} selectedId={selected}
                  onSelect={setSelected} reduced pose="idle" signText={planetName} decor={visitDecor} />
              ) : (
                <GardenWorld plants={scenePlants} gardens={gardens} selectedId={selected} onSelect={setSelected}
                  mode="garden" reduced={false} pose="idle" lampState="idle" signText={planetName}
                  signSub="同学 · 只读" recenterKey={0} intro="none" readOnly
                  decor={visitDecor} onFail={() => setFailed(true)} />
              )}
              {!illustrated && <p className="visit-gesture">拖动旋转 · 双指缩放</p>}
            </section>
            <section className="visit-stages" aria-labelledby="visit-stages-title">
              <h2 id="visit-stages-title">分享的知识点</h2>
              {scenePlants.length ? <ul>{scenePlants.map(plant => (
                <li key={plant.id}>
                  <button className="visit-plant" type="button" aria-pressed={selected === plant.id} onClick={() => setSelected(plant.id)}>
                    <span>{plant.conceptName}</span><b>{STAGE_NAME[plant.stage]}</b>
                  </button>
                </li>
              ))}</ul> : <p>这颗星球暂无已分享的知识点阶段。</p>}
              {illustrated && view === "3d" && <p className="visit-view-note" role="status">当前浏览器未能打开 3D，已显示绘本视图。</p>}
              <Link className="btn btn-soft btn-sm visit-explore" href={classId ? `/space?p=galaxy&class=${encodeURIComponent(classId)}` : "/space?p=galaxy"}>看其他星球和学习成果</Link>
            </section>
          </div>
        </>}
      </main>
    </div>
  );
}
