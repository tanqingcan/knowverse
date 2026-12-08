/** Two real student sessions on a seeded, local QA instance. No model calls or demo reset. */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:3000";
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(base).hostname)) throw Error("Use a local QA instance");
const output = process.argv[2] || "test-results/class-collaboration";
await fs.mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined, headless: true, args: ["--disable-webgl"] });
const problems = [], steps = [];
const className = "数据库共学验收 " + Date.now().toString(36);
const groupTitle = "外连接条件互讲";
const summary = "## 核对结论\n把右表的筛选条件放在 ON 中，可以保留左表未匹配的行。";
const revised = "## 修订结论\nWHERE 在连接结果上筛选，可能排除右侧为 NULL 的行。";
async function student(handle) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", err => problems.push(err.message));
  await page.goto(base);
  await page.getByRole("navigation", { name: "入口" }).getByRole("button", { name: "登录", exact: true }).click();
  const form = page.getByRole("form", { name: "登录" });
  await form.getByLabel("登录名").fill(handle);
  await form.getByLabel("密码").fill("knowverse");
  await Promise.all([page.waitForURL("**/space**"), form.getByRole("button", { name: "进入", exact: true }).click()]);
  const pref = await ctx.request.post(base+"/api/me/preferences", { data: { renderMode: "2d", reducedMotion: true } });
  assert.ok(pref.ok());
  await page.goto(base+"/space?p=galaxy");
  await page.getByRole("button", { name: "刷新班级", exact: true }).waitFor();
  return page;
}
async function post(page, button, route, method = "POST") {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === method && new URL(r.url()).pathname === route),
    button.click(),
  ]);
  const reply = await response.json();
  assert.ok(response.ok() && reply.ok, JSON.stringify(reply.error));
  return reply.data;
}
async function refresh(page, classId) {
  await Promise.all([page.waitForResponse(r => r.request().method()==="GET" && new URL(r.url()).pathname===`/api/classes/${classId}/cards` && r.ok()),
    page.getByRole("button", {name:"刷新班级",exact:true}).click()]);
}
async function intent(page, id, direction) {
  await page.getByText("我在本班的分享设置",{exact:true}).click();
  const enable=page.getByLabel("参与本班学习伙伴匹配",{exact:true});
  await post(page,enable,`/api/classes/${id}/sharing`);
  await page.getByRole("button",{name:"小组共学",exact:true}).click();
  await page.getByLabel("意愿方向",{exact:true}).selectOption(direction);
  const select=page.getByLabel("意愿知识点",{exact:true});
  const value=await select.locator("option").filter({hasText:"左外连接"}).first().getAttribute("value");
  await select.selectOption(value);
  await post(page,page.getByRole("button",{name:"保存意愿",exact:true}),`/api/classes/${id}/intents`);
  return value;
}
async function send(page, group, groupId, kind, text) {
  await group.getByLabel("贡献类型",{exact:true}).selectOption(kind);
  await group.getByLabel("讨论内容",{exact:true}).fill(text);
  await post(page,group.getByRole("button",{name:"提交贡献",exact:true}),`/api/groups/${groupId}/contributions`);
  await group.getByText(text,{exact:true}).waitFor();
}

let a,b;
try {
  a=await student("demo"); b=await student("xingye");
  await a.getByText("加入或创建班级",{exact:true}).click();
  await a.getByLabel("新班级名称",{exact:true}).fill(className);
  const created=await post(a,a.getByRole("button",{name:"创建班级",exact:true}),"/api/classes");
  const id=created.classId;
  await a.locator(".collab-toolbar").getByText(created.joinCode,{exact:true}).waitFor();
  const shownCode=await a.locator(".collab-toolbar strong").textContent();
  await b.getByText("加入或创建班级",{exact:true}).click();
  await b.getByLabel("班级邀请码",{exact:true}).fill(shownCode);
  await post(b,b.getByRole("button",{name:"加入班级",exact:true}),"/api/classes/join");
  await b.locator(".collab-toolbar").getByText(shownCode,{exact:true}).waitFor();
  await b.getByRole("heading",{name:"同学的学习进度",exact:true}).waitFor();
  assert.equal(await b.getByRole("heading",{name:"共学小组",exact:true}).count(),0);
  steps.push("两份浏览器会话通过页面建班，另一学生用界面显示的邀请码加入");

  const topic=await intent(a,id,"seek");await intent(b,id,"offer");
  await b.getByRole("button",{name:"宇宙流",exact:true}).click();
  await post(a,a.getByLabel("在本班公开星球与本命花",{exact:true}),`/api/classes/${id}/sharing`);
  await refresh(b,id);
  const progress=b.getByRole("article",{name:"小屿的学习进度",exact:true});
  await progress.getByText("本班可参观星球，学习阶段由本人保留。",{exact:true}).waitFor();
  assert.equal(await progress.getByRole("list",{name:"当前知识点阶段"}).count(),0);
  await post(a,a.getByLabel("随星球分享植物的成长阶段",{exact:true}),`/api/classes/${id}/sharing`);
  await refresh(b,id);
  await progress.getByRole("list",{name:"当前知识点阶段"}).getByText("左外连接",{exact:true}).waitFor();
  const [visit]=await Promise.all([
    b.waitForResponse(r=>new URL(r.url()).pathname.startsWith("/api/planets/") && new URL(r.url()).searchParams.get("class")===id),
    b.getByRole("link",{name:"参观 小屿 的星球",exact:true}).click()
  ]);
  const view=await visit.json();
  assert.ok(visit.ok() && view.data.plants.length>0);
  await b.getByRole("link",{name:"返回班级共学",exact:true}).click();
  await b.locator(".collab-toolbar").getByText(shownCode,{exact:true}).waitFor();
  await b.getByRole("button",{name:"小组共学",exact:true}).click();
  steps.push("宇宙流默认展示同班分享内容，关闭阶段分享时不显示阶段，开启后显示具体知识点并可只读参观");
  await refresh(a,id);
  const match=a.locator(".class-workspace > section").filter({has:a.getByRole("heading",{name:"互补学习伙伴",exact:true})});
  await match.getByText("星野（演示同学）",{exact:true}).waitFor();
  await match.screenshot({path:path.join(output,"01-互补伙伴.png"),animations:"disabled"});
  await match.getByRole("button",{name:"围绕「左外连接」发起小组",exact:true}).click();
  assert.equal(await a.getByLabel("小组知识点",{exact:true}).inputValue(),topic);
  await a.getByLabel("小组名称",{exact:true}).fill(groupTitle);
  const {groupId}=await post(a,a.getByRole("button",{name:"创建共学小组",exact:true}),`/api/classes/${id}/groups`);
  await refresh(b,id);
  const ga=a.getByRole("article",{name:groupTitle,exact:true}),gb=b.getByRole("article",{name:groupTitle,exact:true});
  await post(b,gb.getByRole("button",{name:"加入小组",exact:true}),`/api/groups/${groupId}/join`);
  await gb.getByText("已满员 · 2/2 人",{exact:true}).waitFor();
  steps.push("同一知识点求助与辅导匹配，从伙伴预填主题发起双人组，第二人加入后满员");

  await send(b,gb,groupId,"question","右表条件写在 WHERE 中，为什么会少几行？");
  await refresh(a,id);await ga.getByText("右表条件写在 WHERE 中，为什么会少几行？",{exact:true}).waitFor();
  await send(a,ga,groupId,"explanation","未匹配行的右表列为 NULL，WHERE 条件可能将其过滤。");
  await send(b,gb,groupId,"review","用课件的未匹配行复核，ON 中的条件保留了该行。");
  await refresh(a,id);await ga.getByText("用课件的未匹配行复核，ON 中的条件保留了该行。",{exact:true}).waitFor();
  assert.equal(await ga.locator(".collab-discussion li").count(),3);
  await ga.locator(".collab-discussion").screenshot({path:path.join(output,"02-三类共学贡献.png"),animations:"disabled"});
  assert.equal(await gb.getByText("整理小结并结题",{exact:true}).count(),0);
  await ga.getByText("整理小结并结题",{exact:true}).click();
  await ga.getByLabel("共学小结",{exact:true}).fill(summary);
  const outcome=await post(a,ga.getByRole("button",{name:"发布到本班并结题",exact:true}),`/api/groups/${groupId}/finish`);
  await refresh(b,id);
  await gb.getByText("已结题 · 2/2 人",{exact:true}).waitFor();
  assert.equal(await gb.getByRole("button",{name:"提交贡献",exact:true}).count(),0);
  await gb.getByRole("button",{name:"阅读本组成果 v1",exact:true}).click();
  const result=b.locator(`#class-card-${outcome.cardId}`);
  await result.getByRole("heading",{name:"核对结论",exact:true}).waitFor();
  await result.screenshot({path:path.join(output,"03-班级成果卡.png"),animations:"disabled"});
  await b.locator(".class-feed").screenshot({path:path.join(output,"05-宇宙流.png"),animations:"disabled"});
  steps.push("两人提交提问、讲解、复核，发起人结题，同学展开并读到 v1 成果正文，原讨论仍可读");

  await a.goto(base+"/space?p=cards");
  const myCard=a.locator(".card.section").filter({has:a.getByRole("button",{name:`从「${className}」撤下 v1`,exact:true})});
  await myCard.getByRole("button",{name:"修订",exact:true}).click();
  await a.getByLabel("内容（Markdown）",{exact:true}).fill(revised);
  await a.getByLabel("修订说明",{exact:true}).fill("补充执行顺序");
  await post(a,a.getByRole("button",{name:"保存版本",exact:true}),"/api/cards");
  await refresh(b,id);
  assert.equal(await result.getByRole("heading",{name:"修订结论",exact:true}).count(),0);
  await post(a,myCard.getByRole("button",{name:`发布 v2 到「${className}」`,exact:true}),"/api/cards/publish");
  await refresh(b,id);
  await result.getByRole("heading",{name:"修订结论",exact:true}).waitFor();
  await b.setViewportSize({width:390,height:844});
  assert.ok(await b.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
  await result.screenshot({path:path.join(output,"04-手机阅读修订版.png"),animations:"disabled"});
  await post(a,a.getByRole("button",{name:`从「${className}」撤下 v2`,exact:true}),"/api/cards/publish","DELETE");
  await refresh(b,id);
  await result.waitFor({state:"detached"});
  await b.getByRole("button",{name:"小组共学",exact:true}).click();
  await gb.getByText("本组成果当前未在本班公开。",{exact:true}).waitFor();
  assert.equal(await result.count(),0);
  await b.reload();await b.locator(".collab-toolbar").getByText(shownCode,{exact:true}).waitFor();
  await b.getByRole("heading",{name:"本班学习成果",exact:true}).waitFor();
  steps.push("保存修订仍只见旧版，显式发布后同学看到 v2；按班撤下后正文消失，手机宽度与班级深链接通过");
  assert.deepEqual(problems,[]);
  await fs.writeFile(path.join(output,"双账号验收.json"),JSON.stringify({className,groupTitle,steps,pageErrors:problems},null,2));
  console.log("CLASS_COLLAB_OK",steps.join(" / "));
} catch(e) {
  for(const [i,page] of [a,b].entries())if(page)await page.screenshot({path:path.join(output,`failed-${i}.png`)}).catch(()=>{});
  throw e;
} finally {
  await browser.close();
}
