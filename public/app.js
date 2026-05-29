'use strict';

const MEALS = ['breakfast', 'lunch', 'dinner'];
const MEAL_LABEL = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐' };
const CATEGORY_ORDER = ['荤菜', '素菜', '主食', '汤', '饮品', '其他'];

const state = {
  date: todayStr(),
  meal: 'breakfast',
  dishes: [],
  // 当前日期三餐的点单： { breakfast: Map<dishId, qty>, ... }
  order: { breakfast: new Map(), lunch: new Map(), dinner: new Map() },
};

// ---------- 工具 ----------

function todayStr(d = new Date()) {
  const tz = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return tz.toISOString().slice(0, 10);
}

function shiftDate(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return todayStr(d);
}

function weekdayLabel(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  const names = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const wd = names[d.getDay()];
  if (dateStr === todayStr()) return `今天 · ${wd}`;
  if (dateStr === shiftDate(todayStr(), 1)) return `明天 · ${wd}`;
  if (dateStr === shiftDate(todayStr(), -1)) return `昨天 · ${wd}`;
  return wd;
}

async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '请求失败');
  return data;
}

let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- 数据加载 ----------

async function loadDishes() {
  state.dishes = await api('GET', '/api/dishes');
}

async function loadOrder() {
  const data = await api('GET', `/api/orders?date=${state.date}`);
  for (const meal of MEALS) {
    const map = new Map();
    for (const it of data.meals[meal] || []) map.set(it.dishId, it.qty);
    state.order[meal] = map;
  }
}

async function saveMeal(meal) {
  const items = [...state.order[meal].entries()].map(([dishId, qty]) => ({ dishId, qty }));
  await api('PUT', '/api/orders', { date: state.date, meal, items });
}

// ---------- 渲染：点餐页 ----------

function renderDatePicker() {
  document.getElementById('datePicker').value = state.date;
  document.getElementById('dateLabel').textContent = weekdayLabel(state.date);
}

function renderPicker() {
  const wrap = document.getElementById('dishPicker');
  const empty = document.getElementById('orderEmpty');
  if (state.dishes.length === 0) {
    wrap.innerHTML = '';
    empty.hidden = false;
    return;
  }
  empty.hidden = true;

  // 按分类分组
  const groups = {};
  for (const d of state.dishes) {
    (groups[d.category] || (groups[d.category] = [])).push(d);
  }
  const cats = Object.keys(groups).sort(
    (a, b) => catRank(a) - catRank(b) || a.localeCompare(b, 'zh')
  );

  const selected = state.order[state.meal];
  wrap.innerHTML = cats.map((cat) => {
    const rows = groups[cat]
      .sort((a, b) => a.name.localeCompare(b.name, 'zh'))
      .map((d) => {
        const isSel = selected.has(d.id);
        const qty = selected.get(d.id) || 1;
        return `
        <div class="dish-row ${isSel ? 'selected' : ''}" data-id="${d.id}">
          <div class="dish-info" data-action="toggle">
            <span class="dish-check">${isSel ? '✓' : ''}</span>
            <span class="dish-name">${escapeHtml(d.name)}</span>
          </div>
          <div class="qty-control ${isSel ? '' : 'hidden'}">
            <button class="qty-btn" data-action="dec">−</button>
            <span class="qty-num">${qty}</span>
            <button class="qty-btn" data-action="inc">＋</button>
          </div>
        </div>`;
      }).join('');
    return `<div class="cat-group"><div class="cat-title">${escapeHtml(cat)}</div>${rows}</div>`;
  }).join('');
}

function catRank(cat) {
  const i = CATEGORY_ORDER.indexOf(cat);
  return i === -1 ? CATEGORY_ORDER.length : i;
}

// 点击事件委托（点餐页）
document.getElementById('dishPicker').addEventListener('click', async (e) => {
  const row = e.target.closest('.dish-row');
  if (!row) return;
  const dishId = row.dataset.id;
  const action = e.target.closest('[data-action]')?.dataset.action;
  const map = state.order[state.meal];

  if (action === 'toggle') {
    if (map.has(dishId)) map.delete(dishId);
    else map.set(dishId, 1);
  } else if (action === 'inc') {
    map.set(dishId, Math.min((map.get(dishId) || 1) + 1, 99));
  } else if (action === 'dec') {
    const cur = map.get(dishId) || 1;
    if (cur <= 1) map.delete(dishId);
    else map.set(dishId, cur - 1);
  } else {
    return;
  }
  renderPicker();
  try {
    await saveMeal(state.meal);
  } catch (err) {
    toast(err.message);
  }
});

// ---------- 渲染：菜品管理页 ----------

function renderDishList() {
  const list = document.getElementById('dishList');
  const empty = document.getElementById('dishEmpty');
  if (state.dishes.length === 0) {
    list.innerHTML = '';
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  const sorted = [...state.dishes].sort(
    (a, b) => catRank(a.category) - catRank(b.category) || a.name.localeCompare(b.name, 'zh')
  );
  list.innerHTML = sorted.map((d) => `
    <div class="dish-item" data-id="${d.id}">
      <div class="meta">
        <span class="cat-badge">${escapeHtml(d.category)}</span>
        <span class="name">${escapeHtml(d.name)}</span>
      </div>
      <div class="dish-actions">
        <button class="icon-btn" data-action="edit">改名</button>
        <button class="icon-btn del" data-action="delete">删除</button>
      </div>
    </div>`).join('');
}

document.getElementById('addDishForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const nameEl = document.getElementById('dishName');
  const name = nameEl.value.trim();
  if (!name) return;
  const category = document.getElementById('dishCategory').value;
  try {
    await api('POST', '/api/dishes', { name, category });
    nameEl.value = '';
    await loadDishes();
    renderDishList();
    renderPicker();
    toast('已添加');
  } catch (err) {
    toast(err.message);
  }
});

document.getElementById('dishList').addEventListener('click', async (e) => {
  const item = e.target.closest('.dish-item');
  if (!item) return;
  const id = item.dataset.id;
  const action = e.target.closest('[data-action]')?.dataset.action;
  const dish = state.dishes.find((d) => d.id === id);
  if (!dish) return;

  if (action === 'edit') {
    const name = prompt('修改菜名：', dish.name);
    if (name === null) return;
    const trimmed = name.trim();
    if (!trimmed) return toast('菜名不能为空');
    try {
      await api('PUT', `/api/dishes/${id}`, { name: trimmed });
      await loadDishes();
      renderDishList();
      renderPicker();
      toast('已修改');
    } catch (err) { toast(err.message); }
  } else if (action === 'delete') {
    if (!confirm(`删除「${dish.name}」？已点的记录也会一并移除。`)) return;
    try {
      await api('DELETE', `/api/dishes/${id}`);
      await loadDishes();
      await loadOrder();
      renderDishList();
      renderPicker();
      toast('已删除');
    } catch (err) { toast(err.message); }
  }
});

// ---------- 渲染：今日汇总页 ----------

function renderSummary() {
  document.getElementById('summaryDate').textContent = `${state.date} ${weekdayLabel(state.date)}`;
  const content = document.getElementById('summaryContent');
  const empty = document.getElementById('summaryEmpty');
  const dishMap = new Map(state.dishes.map((d) => [d.id, d]));

  let total = 0;
  const html = MEALS.map((meal) => {
    const map = state.order[meal];
    if (map.size === 0) return '';
    total += map.size;
    const lis = [...map.entries()].map(([id, qty]) => {
      const d = dishMap.get(id);
      if (!d) return '';
      return `<li>${escapeHtml(d.name)}${qty > 1 ? `<span class="qty">×${qty}</span>` : ''}</li>`;
    }).join('');
    return `<div class="summary-meal"><h3>${MEAL_LABEL[meal]}</h3><ul>${lis}</ul></div>`;
  }).join('');

  if (total === 0) {
    content.innerHTML = '';
    empty.hidden = false;
  } else {
    empty.hidden = true;
    content.innerHTML = html;
  }
}

// ---------- 视图与导航 ----------

function switchView(view) {
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  document.getElementById(`view-${view}`).classList.add('active');
  document.querySelectorAll('.nav-btn').forEach((b) =>
    b.classList.toggle('active', b.dataset.view === view));
  if (view === 'summary') renderSummary();
  if (view === 'dishes') renderDishList();
  if (view === 'order') renderPicker();
}

document.querySelector('.bottom-nav').addEventListener('click', (e) => {
  const btn = e.target.closest('.nav-btn');
  if (btn) switchView(btn.dataset.view);
});

document.getElementById('mealTabs').addEventListener('click', (e) => {
  const tab = e.target.closest('.meal-tab');
  if (!tab) return;
  state.meal = tab.dataset.meal;
  document.querySelectorAll('.meal-tab').forEach((t) =>
    t.classList.toggle('active', t === tab));
  renderPicker();
});

async function changeDate(newDate) {
  state.date = newDate;
  renderDatePicker();
  try {
    await loadOrder();
  } catch (err) { toast(err.message); }
  renderPicker();
}

document.getElementById('prevDay').addEventListener('click', () => changeDate(shiftDate(state.date, -1)));
document.getElementById('nextDay').addEventListener('click', () => changeDate(shiftDate(state.date, 1)));
document.getElementById('datePicker').addEventListener('change', (e) => {
  if (e.target.value) changeDate(e.target.value);
});

// ---------- 初始化 ----------

async function init() {
  renderDatePicker();
  try {
    await loadDishes();
    await loadOrder();
  } catch (err) {
    toast('加载失败：' + err.message);
  }
  renderPicker();
}

init();
