// 家庭版点餐系统 —— 零第三方依赖，仅用 Node.js 内置模块
// 数据持久化到本地 data.json 文件，启动即用：node server.js

import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_FILE = path.join(__dirname, 'data.json');

const MEALS = ['breakfast', 'lunch', 'dinner'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// ---------- 数据存取 ----------

let dataCache = null;

function defaultData() {
  return { dishes: [], orders: {} };
}

async function loadData() {
  if (dataCache) return dataCache;
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    dataCache = {
      dishes: Array.isArray(parsed.dishes) ? parsed.dishes : [],
      orders: parsed.orders && typeof parsed.orders === 'object' ? parsed.orders : {},
    };
  } catch {
    dataCache = defaultData();
  }
  return dataCache;
}

let writeQueue = Promise.resolve();
async function saveData() {
  // 串行化写入，避免并发写坏文件；先写临时文件再原子重命名
  writeQueue = writeQueue.then(async () => {
    const tmp = DATA_FILE + '.tmp';
    await fs.writeFile(tmp, JSON.stringify(dataCache, null, 2), 'utf8');
    await fs.rename(tmp, DATA_FILE);
  });
  return writeQueue;
}

// ---------- HTTP 辅助 ----------

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1e6) { // 限制 1MB，防止异常请求
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('JSON 格式错误'));
      }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

async function serveStatic(req, res, urlPath) {
  let rel = urlPath === '/' ? '/index.html' : urlPath;
  // 防目录穿越
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  try {
    const content = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
    });
    res.end(content);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
}

// ---------- 业务逻辑 ----------

function normalizeMealItems(items, dishes) {
  // items: [{ dishId, qty }]，过滤掉不存在的菜，合并重复项，数量取正整数
  const dishIds = new Set(dishes.map((d) => d.id));
  const merged = new Map();
  if (!Array.isArray(items)) return [];
  for (const it of items) {
    if (!it || !dishIds.has(it.dishId)) continue;
    let qty = Number(it.qty);
    if (!Number.isFinite(qty) || qty < 1) qty = 1;
    qty = Math.min(Math.floor(qty), 99);
    merged.set(it.dishId, (merged.get(it.dishId) || 0) + qty);
  }
  return [...merged.entries()].map(([dishId, qty]) => ({ dishId, qty: Math.min(qty, 99) }));
}

async function handleApi(req, res, url) {
  const data = await loadData();
  const segments = url.pathname.split('/').filter(Boolean); // ['api', 'dishes', ...]
  const resource = segments[1];
  const id = segments[2];

  // ===== 菜品 /api/dishes =====
  if (resource === 'dishes') {
    if (req.method === 'GET') {
      return sendJson(res, 200, data.dishes);
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      const name = String(body.name || '').trim();
      if (!name) return sendJson(res, 400, { error: '菜名不能为空' });
      if (name.length > 30) return sendJson(res, 400, { error: '菜名过长' });
      const category = String(body.category || '其他').trim().slice(0, 10) || '其他';
      const dish = { id: crypto.randomUUID(), name, category, createdAt: Date.now() };
      data.dishes.push(dish);
      await saveData();
      return sendJson(res, 201, dish);
    }
    if (req.method === 'PUT' && id) {
      const body = await readBody(req);
      const dish = data.dishes.find((d) => d.id === id);
      if (!dish) return sendJson(res, 404, { error: '菜品不存在' });
      if (body.name !== undefined) {
        const name = String(body.name).trim();
        if (!name) return sendJson(res, 400, { error: '菜名不能为空' });
        if (name.length > 30) return sendJson(res, 400, { error: '菜名过长' });
        dish.name = name;
      }
      if (body.category !== undefined) {
        dish.category = String(body.category).trim().slice(0, 10) || '其他';
      }
      await saveData();
      return sendJson(res, 200, dish);
    }
    if (req.method === 'DELETE' && id) {
      const idx = data.dishes.findIndex((d) => d.id === id);
      if (idx === -1) return sendJson(res, 404, { error: '菜品不存在' });
      data.dishes.splice(idx, 1);
      // 同时从所有订单里移除该菜
      for (const date of Object.keys(data.orders)) {
        for (const meal of MEALS) {
          const list = data.orders[date][meal];
          if (Array.isArray(list)) {
            data.orders[date][meal] = list.filter((it) => it.dishId !== id);
          }
        }
      }
      await saveData();
      return sendJson(res, 200, { ok: true });
    }
  }

  // ===== 订单 /api/orders =====
  if (resource === 'orders') {
    if (req.method === 'GET') {
      const date = url.searchParams.get('date');
      if (!date || !DATE_RE.test(date)) {
        return sendJson(res, 400, { error: '日期格式应为 YYYY-MM-DD' });
      }
      const dayOrders = data.orders[date] || {};
      const result = {};
      for (const meal of MEALS) {
        result[meal] = Array.isArray(dayOrders[meal]) ? dayOrders[meal] : [];
      }
      return sendJson(res, 200, { date, meals: result });
    }
    if (req.method === 'PUT') {
      const body = await readBody(req);
      const date = String(body.date || '');
      const meal = String(body.meal || '');
      if (!DATE_RE.test(date)) return sendJson(res, 400, { error: '日期格式应为 YYYY-MM-DD' });
      if (!MEALS.includes(meal)) return sendJson(res, 400, { error: '餐次不合法' });
      const items = normalizeMealItems(body.items, data.dishes);
      if (!data.orders[date]) data.orders[date] = {};
      data.orders[date][meal] = items;
      // 若某天三餐皆空则清理，保持文件整洁
      const day = data.orders[date];
      if (MEALS.every((m) => !day[m] || day[m].length === 0)) {
        delete data.orders[date];
      }
      await saveData();
      return sendJson(res, 200, { date, meal, items });
    }
  }

  return sendJson(res, 404, { error: '接口不存在' });
}

// ---------- 服务器 ----------

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else {
      await serveStatic(req, res, url.pathname);
    }
  } catch (err) {
    sendJson(res, 400, { error: err.message || '请求处理失败' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`家庭点餐系统已启动：http://localhost:${PORT}`);
  console.log(`手机访问：在同一 WiFi 下打开 http://<本机IP>:${PORT}`);
});
