/* Learner.io — Roadmap engine + UI (PS 20, 4-hour MVP)
   Deterministic scheduling: topological order by prerequisites,
   packed into weeks respecting weekly capacity. AI never decides weeks. */
const LS_KEY = "learnerio_state_v2";
const DAY_NAMES = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const SKILL_ORDER = ["python","javascript","java","cpp","go","sql","react","custom"];

let state = loadState();
let plan = null; // computed schedule

/* ---------- persistence ---------- */
function loadState(){
  try{ const s = JSON.parse(localStorage.getItem(LS_KEY)); if(s) return s; }catch(e){}
  return { skill:"python", customSkill:"", level:"Beginner", weeks:12, hpd:2, dpw:5,
    startDate: new Date().toISOString().slice(0,10),
    status:{}, notes:{}, practice:{}, quizScores:{}, dayChecks:{}, actualHours:{}, rescheduleCount:0 };
}
function saveState(){ localStorage.setItem(LS_KEY, JSON.stringify(state)); }

/* ---------- helpers ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s??"").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function toast(msg){ const t=$("toast"); t.textContent=msg; t.classList.add("show"); clearTimeout(t._h); t._h=setTimeout(()=>t.classList.remove("show"),3200); }
function fmtDate(d){ return d.toLocaleDateString("en-IN",{day:"numeric",month:"short"}); }
function weekStart(n){ const d=new Date(state.startDate+"T00:00:00"); d.setDate(d.getDate()+(n-1)*7); return d; }
function weekEnd(n){ const d=weekStart(n); d.setDate(d.getDate()+6); return d; }
function currentWeek(){
  const now=new Date(), start=new Date(state.startDate+"T00:00:00");
  const diff=Math.floor((now-start)/86400000);
  return Math.min(Math.max(Math.floor(diff/7)+1,1), state.weeks);
}

/* ---------- curriculum selection ---------- */
function getCurriculum(){
  if(state.skill==="custom") return genericCurriculum(state.customSkill.trim() || "My Skill");
  return CURRICULA[state.skill] || CURRICULA.python;
}
function visibleTopics(){
  let topics = getCurriculum().topics.slice();
  // Level adaptation: Intermediate skips first 2 basics, Advanced skips first 4
  if(state.level==="Intermediate") topics = topics.slice(2);
  if(state.level==="Advanced") topics = topics.slice(4);
  return topics;
}

/* ---------- scheduling engine ---------- */
function topoSort(topics){
  const byId = {}; topics.forEach(t=>byId[t.id]=t);
  const indeg={}, adj={};
  topics.forEach(t=>{ indeg[t.id]=0; adj[t.id]=[]; });
  topics.forEach(t=>{ (t.prereqs||[]).forEach(p=>{ if(byId[p]){ adj[p].push(t.id); indeg[t.id]++; } }); });
  const q = topics.filter(t=>indeg[t.id]===0).map(t=>t.id);
  const order=[];
  while(q.length){ const id=q.shift(); order.push(byId[id]); (adj[id]||[]).forEach(n=>{ if(--indeg[n]===0) q.push(n); }); }
  // cycle fallback: append any leftovers in original order
  topics.forEach(t=>{ if(!order.includes(t)) order.push(t); });
  return order;
}

function buildPlan(){
  const topics = topoSort(visibleTopics());
  const weeklyCap = state.hpd * state.dpw;
  const totalAvail = weeklyCap * state.weeks;
  const totalEst = topics.reduce((a,t)=>a+t.hours,0);
  // Scale hours so the path fits the chosen weeks (more time = deeper per topic)
  const scale = totalEst>0 ? Math.min(2.5, Math.max(0.5, totalAvail/totalEst)) : 1;
  const scaled = topics.map(t=>({...t, adjHours: Math.max(1, Math.round(t.hours*scale*2)/2)}));

  // Greedy pack into weeks, splitting large topics
  const weeks = Array.from({length:state.weeks},()=>({segments:[]}));
  let wi=0, used=0;
  scaled.forEach(t=>{
    let remaining=t.adjHours;
    while(remaining>0){
      if(wi>=state.weeks){ weeks.push({segments:[]}); }
      const room = weeklyCap - used;
      if(room<=0){ wi++; used=0; continue; }
      const take = Math.min(room, remaining);
      weeks[wi].segments.push({topic:t, hours:Math.round(take*2)/2});
      used+=take; remaining-=take;
      if(remaining>0){ wi++; used=0; }
    }
  });
  // Milestones: every ~1/3, plus capstone at the end
  const milestones = {};
  if(state.weeks>=3) milestones[Math.ceil(state.weeks/3)] = "🏁 Milestone: Foundations solid — you can build small programs unaided.";
  if(state.weeks>=6) milestones[Math.ceil(state.weeks*2/3)] = "🏁 Milestone: Core concepts mastered — start your mini-project.";
  milestones[weeks.length] = "🎓 Final milestone: Capstone shipped! Publish it and celebrate.";
  return { topics:scaled, weeks, weeklyCap, totalAvail, totalEst, scale, milestones, totalAdj: scaled.reduce((a,t)=>a+t.adjHours,0), overflow: weeks.length>state.weeks };
}

/* ---------- progress ---------- */
function topicStatus(id){ return state.status[id] || "pending"; }
function overallProgress(){
  if(!plan) return 0;
  let done=0, total=0;
  plan.topics.forEach(t=>{ total+=t.adjHours; if(topicStatus(t.id)==="done") done+=t.adjHours; });
  return total? Math.round(done/total*100) : 0;
}
function weekProgress(n){
  const w=plan.weeks[n-1]; if(!w) return 0;
  let done=0,total=0;
  w.segments.forEach(s=>{ total+=s.hours; if(topicStatus(s.topic.id)==="done") done+=s.hours; });
  return total? Math.round(done/total*100) : 0;
}
function computeStreak(){
  // consecutive checked study days counting back from today (simple, local)
  const checked = new Set();
  Object.entries(state.dayChecks).forEach(([k,v])=>{ if(v) checked.add(k); });
  let streak=0;
  for(let i=0;i<365;i++){
    const d=new Date(); d.setDate(d.getDate()-i);
    const key=d.toISOString().slice(0,10);
    // find if this date was a study day in its week
    const start=new Date(state.startDate+"T00:00:00");
    const diff=Math.floor((d-start)/86400000);
    if(diff<0) break;
    const wk=Math.floor(diff/7)+1, dow=(d.getDay()+6)%7; // Mon=0
    const studyDays = state.dpw>=7 ? [0,1,2,3,4,5,6] : [0,1,2,3,4].slice(0,state.dpw);
    if(!studyDays.includes(dow)) continue;
    if(checked.has(`w${wk}-d${dow}`)) streak++; else if(i===0) continue; else break;
  }
  return streak;
}

/* ---------- rendering ---------- */
function renderSkillGrid(){
  const g=$("skillGrid"); g.innerHTML="";
  SKILL_ORDER.forEach(k=>{
    const b=document.createElement("button");
    b.className="skill-btn"+(state.skill===k?" active":"");
    if(k==="custom"){ b.textContent="✨ Custom"; }
    else { const c=CURRICULA[k]; b.textContent=`${c.icon} ${c.name}`; }
    b.onclick=()=>{ state.skill=k; saveState(); renderSkillGrid(); updateSummary(); };
    g.appendChild(b);
  });
  $("customRow").hidden = state.skill!=="custom";
}
function updateSummary(){
  const cap = state.hpd*state.dpw, total=cap*state.weeks;
  $("genSummary").innerHTML = `📊 <b>${cap} hrs/week</b> × ${state.weeks} weeks = <b>${total} total hours</b> · ${state.level} level · ${state.dpw} days/week`;
  $("weeksOut").textContent = `${state.weeks} weeks`;
  $("hpdOut").textContent = `${state.hpd} hrs/day`;
}
function renderHeroStats(){
  const c=getCurriculum();
  $("hsTopics").textContent = visibleTopics().length;
  $("hsWeeks").textContent = state.weeks;
  $("hsHours").textContent = state.hpd*state.dpw*state.weeks + "h";
  $("hsStreak").textContent = computeStreak() + " 🔥";
}

function renderRoadmap(){
  plan = buildPlan();
  const c=getCurriculum();
  $("roadmap").hidden=false;
  $("rmSkillEyebrow").textContent = `${c.icon} Your roadmap · ${state.level}`;
  $("rmTitle").textContent = `Learning ${c.name} in ${state.weeks} weeks`;
  $("rmChips").innerHTML = [
    `Level <b>${state.level}</b>`,`<b>${state.weeks} weeks</b>`,`<b>${plan.weeklyCap} hrs/week</b>`,
    `<b>${plan.totalAdj} hrs</b> planned`,`<b>${plan.topics.length} topics</b>`,`Starts <b>${fmtDate(new Date(state.startDate+"T00:00:00"))}</b>`,
    ...(plan.overflow?[`⚠️ Needs <b>${plan.weeks.length} weeks</b> at this pace — pick more weeks or more hrs/day`]:[])
  ].map(x=>`<span class="chip">${x}</span>`).join("");
  updateProgressUI(); renderWeekPills(); renderTimeline(); renderHeroStats();
}
function updateProgressUI(){
  const pct=overallProgress();
  $("progressFill").style.width=pct+"%";
  $("ringFg").style.strokeDashoffset = 213.6 - (213.6*pct/100);
  $("ringPct").textContent=pct+"%";
  $("navProgress").textContent=pct+"% complete";
  const doneCount = plan ? plan.topics.filter(t=>topicStatus(t.id)==="done").length : 0;
  $("progressCaption").textContent = plan ? `${doneCount}/${plan.topics.length} topics completed · Progress is based on completed workload, not just weeks passed.` : "";
}
function renderWeekPills(){
  const cur=currentWeek();
  $("weekPills").innerHTML = plan.weeks.map((w,i)=>{
    const n=i+1, p=weekProgress(n);
    const cls = p===100?"done":(n===cur?"current":"");
    return `<button class="week-pill ${cls}" onclick="scrollToWeek(${n})">W${n}<small>${p}%</small></button>`;
  }).join("");
  const doneWeeks = plan.weeks.filter((w,i)=>weekProgress(i+1)===100).length;
  $("trackerSummary").textContent = `— ${doneWeeks}/${plan.weeks.length} weeks complete`;
}
function scrollToWeek(n){ const el=$("week-"+n); if(el) el.scrollIntoView({behavior:"smooth",block:"start"}); }

function studyDayIndexes(){
  // Map dpw to Mon-based indexes: 3->[0,2,4], 4->[0,1,3,4], 5->[0..4], 6->[0..5], 7->all
  const m={3:[0,2,4],4:[0,1,3,4],5:[0,1,2,3,4],6:[0,1,2,3,4,5],7:[0,1,2,3,4,5,6]};
  return m[state.dpw]||[0,1,2,3,4];
}

function renderTimeline(){
  const tl=$("timeline"); const cur=currentWeek();
  const q=($("topicSearch").value||"").toLowerCase();
  const filter=$("weekFilter").value;
  let anyVisible=false;
  tl.innerHTML = plan.weeks.map((w,i)=>{
    const n=i+1, p=weekProgress(n);
    const segs = w.segments.filter(s=>!q || s.topic.title.toLowerCase().includes(q));
    if(filter==="done" && p!==100) return "";
    if(filter==="todo" && p===100) return "";
    if(filter==="current" && n!==cur) return "";
    if(segs.length===0 && q) return "";
    anyVisible=true;
    const days = studyDayIndexes().map(dow=>{
      const key=`w${n}-d${dow}`, checked=!!state.dayChecks[key];
      return `<label class="day-chip ${checked?"checked":""}"><input type="checkbox" ${checked?"checked":""} onchange="toggleDay('${key}',this.checked)">${DAY_NAMES[dow]}</label>`;
    }).join("");
    const actual = state.actualHours[n] ?? "";
    const topicsHtml = segs.map(s=>{
      const t=s.topic, st=topicStatus(t.id);
      const practice = (t.practice||[]).map((pr,pi)=>{
        const key=`${t.id}-p${pi}`, done=!!state.practice[key];
        return `<li class="${done?"checked":""}"><input type="checkbox" ${done?"checked":""} onchange="togglePractice('${key}',this.checked)"><span>${esc(pr)}</span></li>`;
      }).join("");
      const score = state.quizScores[t.id];
      const points = (t.points||[]).map(pt=>`<li>${esc(pt)}</li>`).join("");
      return `<div class="topic ${st==="done"?"done":st==="inprogress"?"inprogress":""}" id="topic-${t.id}">
        <div class="topic-head" onclick="toggleTopic('${t.id}')">
          <span class="status-dot">${st==="done"?"✓":st==="inprogress"?"◐":"○"}</span>
          <span class="topic-title">${esc(t.title)}<small>${s.hours}h this week · ${t.adjHours}h total</small></span>
          ${score!==undefined?`<span class="quiz-score">Quiz ${score}%</span>`:""}
          <span class="topic-hrs">${t.adjHours}h</span><span class="chev">▾</span>
        </div>
        <div class="topic-body">
          <h4>📖 Explained</h4><p>${esc(t.desc)}</p>
          ${points?`<h4>Key points</h4><ul class="key-points">${points}</ul>`:""}
          ${t.example?`<h4>Example</h4><pre class="code-block">${esc(t.example.code)}</pre>`:""}
          <h4>✍️ Practice tasks</h4><ul class="practice-list">${practice}</ul>
          <h4>📝 Your notes</h4>
          <textarea class="notes-area" placeholder="Write your own notes, doubts, links…" oninput="saveNote('${t.id}',this.value)">${esc(state.notes[t.id]||"")}</textarea>
          <div class="topic-actions">
            <div class="status-seg">
              <button class="${st==="pending"?"active":""}" onclick="setStatus('${t.id}','pending')">Pending</button>
              <button class="${st==="inprogress"?"active":""}" onclick="setStatus('${t.id}','inprogress')">In progress</button>
              <button class="${st==="done"?"active":""}" onclick="setStatus('${t.id}','done')">Done ✓</button>
            </div>
            <button class="btn btn-ghost btn-sm" onclick="openQuiz('${t.id}')">🧠 Practice quiz (${(t.quiz||[]).length} Qs)</button>
          </div>
        </div>
      </div>`;
    }).join("");
    return `<section class="week-card glass ${p===100?"done":""}" id="week-${n}">
      <span class="week-node">${p===100?"✓":n}</span>
      <div class="week-head">
        <div><h3>Week ${n} ${n===cur?'<span class="chip" style="color:var(--cyan)">current</span>':""}</h3>
        <div class="week-meta">${fmtDate(weekStart(n))} – ${fmtDate(weekEnd(n))} · ${w.segments.reduce((a,s)=>a+s.hours,0)}h planned · ${p}% done</div></div>
        <div class="hours-log">Actual hrs <input type="number" min="0" step="0.5" value="${actual}" placeholder="0" onchange="logHours(${n},this.value)"> / ${plan.weeklyCap}h</div>
      </div>
      ${plan.milestones[n]?`<span class="milestone">${plan.milestones[n]}</span>`:""}
      <div class="week-progress"><div style="width:${p}%"></div></div>
      <div class="day-tracker"><span style="font-size:.82rem;color:var(--muted)">Study days:</span>${days}</div>
      ${topicsHtml}
    </section>`;
  }).join("");
  $("emptyNote").hidden = anyVisible;
}

/* ---------- interactions ---------- */
function toggleTopic(id){ const el=$("topic-"+id); if(el) el.classList.toggle("open"); }
function setStatus(id, st){
  state.status[id]=st; saveState();
  updateProgressUI(); renderWeekPills(); renderTimeline(); renderHeroStats();
  const el=$("topic-"+id); if(el) el.classList.add("open");
  if(st==="done") toast("🎉 Topic marked done. Keep going!");
}
function togglePractice(key, val){ state.practice[key]=val; saveState(); }
function saveNote(id, val){ state.notes[id]=val; saveState(); }
function toggleDay(key, val){ state.dayChecks[key]=val; saveState(); renderHeroStats(); toast(val?"✅ Study day checked — streak updated!":"Day unchecked"); }
function logHours(n, val){ state.actualHours[n]=parseFloat(val)||0; saveState(); toast(`⏱ Week ${n}: logged ${val}h`); }
function clearFilter(){ $("topicSearch").value=""; $("weekFilter").value="all"; renderTimeline(); }

function reschedule(){
  // Adaptive rescheduling: shift start date forward by 1 week, keep completed progress
  state.rescheduleCount=(state.rescheduleCount||0)+1;
  const d=new Date(state.startDate+"T00:00:00"); d.setDate(d.getDate()+7);
  state.startDate=d.toISOString().slice(0,10);
  saveState(); renderRoadmap();
  toast(`↻ Roadmap rescheduled — unfinished work moved forward (attempt #${state.rescheduleCount}). Completed topics kept ✓`);
}
function resetAll(){
  if(!confirm("Reset this roadmap and all progress? This cannot be undone.")) return;
  localStorage.removeItem(LS_KEY);
  state=loadState(); saveState();
  syncControls(); renderSkillGrid(); updateSummary(); renderRoadmap();
  toast("Roadmap reset. Fresh start! 🌱");
}

/* ---------- quiz ---------- */
let quizState=null;
function openQuiz(topicId){
  const t=plan.topics.find(x=>x.id===topicId); if(!t) return;
  quizState={topic:t, answers:{}, submitted:false};
  $("quizTitle").textContent=`🧠 ${t.title}`;
  $("quizBody").innerHTML=(t.quiz||[]).map((q,qi)=>`
    <div class="quiz-q" id="qq-${qi}"><p>Q${qi+1}. ${esc(q.q)}</p>
    ${q.options.map((o,oi)=>`<button class="quiz-opt" onclick="answerQuiz(${qi},${oi})">${esc(o)}</button>`).join("")}
    <div class="quiz-explain" id="qe-${qi}" hidden></div></div>`).join("")+
    `<button class="btn btn-primary btn-block" id="quizSubmit" onclick="submitQuiz()">Check answers</button><div id="quizResult"></div>`;
  $("quizModal").hidden=false;
}
function answerQuiz(qi, oi){
  if(!quizState || quizState.submitted) return;
  quizState.answers[qi]=oi;
  const box=$("qq-"+qi);
  box.querySelectorAll(".quiz-opt").forEach((b,bi)=>{ b.classList.toggle("correct", bi===oi); if(bi!==oi) b.classList.remove("correct"); });
}
function submitQuiz(){
  if(!quizState) return;
  quizState.submitted=true;
  let correct=0;
  quizState.topic.quiz.forEach((q,qi)=>{
    const picked=quizState.answers[qi];
    const box=$("qq-"+qi);
    box.querySelectorAll(".quiz-opt").forEach((b,bi)=>{
      if(bi===q.answer) b.classList.add("correct");
      else if(bi===picked) b.classList.add("wrong");
    });
    const ex=$("qe-"+qi); ex.hidden=false; ex.textContent="💡 "+q.explain;
    if(picked===q.answer) correct++;
  });
  const pct=Math.round(correct/quizState.topic.quiz.length*100);
  state.quizScores[quizState.topic.id]=pct; saveState();
  $("quizResult").innerHTML=`<div class="quiz-result"><div class="big">${pct}%</div><p style="color:var(--muted)">${correct}/${quizState.topic.quiz.length} correct ${pct>=70?"— great job! 🎉":"— review the explanations and retry."}</p></div>`;
  $("quizSubmit").remove();
  updateProgressUI();
}
function closeQuiz(){ $("quizModal").hidden=true; quizState=null; }

/* ---------- controls wiring ---------- */
function syncControls(){
  $("weeksRange").value=state.weeks; $("hpdRange").value=state.hpd;
  if(state.skill==="custom") $("customSkill").value=state.customSkill||"";
  document.querySelectorAll("#levelSeg .seg-btn").forEach(b=>b.classList.toggle("active", b.dataset.level===state.level));
  document.querySelectorAll("#dpwSeg .seg-btn").forEach(b=>b.classList.toggle("active", +b.dataset.dpw===state.dpw));
}
function init(){
  renderSkillGrid(); syncControls(); updateSummary(); renderHeroStats();
  $("customSkill").addEventListener("input", e=>{ state.customSkill=e.target.value; saveState(); });
  document.querySelectorAll("#levelSeg .seg-btn").forEach(b=>b.onclick=()=>{ state.level=b.dataset.level; saveState(); syncControls(); updateSummary(); });
  document.querySelectorAll("#dpwSeg .seg-btn").forEach(b=>b.onclick=()=>{ state.dpw=+b.dataset.dpw; saveState(); syncControls(); updateSummary(); });
  $("weeksRange").addEventListener("input", e=>{ state.weeks=+e.target.value; saveState(); updateSummary(); });
  $("hpdRange").addEventListener("input", e=>{ state.hpd=+e.target.value; saveState(); updateSummary(); });
  $("generateBtn").onclick=()=>{
    if(state.skill==="custom" && !state.customSkill.trim()){ toast("✨ Type your custom skill first!"); $("customSkill").focus(); return; }
    renderRoadmap();
    document.getElementById("roadmap").scrollIntoView({behavior:"smooth"});
    toast(`🗺 Roadmap generated: ${getCurriculum().name} · ${state.weeks} weeks · ${plan.weeklyCap}h/week`);
  };
  $("topicSearch").addEventListener("input", renderTimeline);
  $("weekFilter").addEventListener("change", renderTimeline);
  $("quizModal").addEventListener("click", e=>{ if(e.target===$("quizModal")) closeQuiz(); });
  // Auto-render saved roadmap on load
  renderRoadmap();
}
init();
