# 🍽️ 家庭点餐系统

一个轻量的家庭版点餐应用，用来安排**每天的一日三餐**。家人录入家里常做的菜，
然后给每一天的早、午、晚餐勾选要吃的菜（可多选、可设份数）。专为**手机浏览器**设计。

## ✨ 功能

- **菜品管理**：自己录入菜名，按 荤菜 / 素菜 / 主食 / 汤 / 饮品 / 其他 分类，可改名、删除
- **一日三餐**：按日期组织，早餐 / 午餐 / 晚餐分别点单
- **多选 + 份数**：每餐可勾选多道菜，每道菜可增减份数
- **今日菜单**：一页看清某天三餐点了什么
- **多设备共享**：数据存在服务器上，家里几部手机访问同一地址实时同步
- **移动端优先**：底部导航、大按钮，适配手机浏览器
- **零第三方依赖**：仅用 Node.js 内置模块，`node server.js` 即可运行

## 🚀 运行

需要 Node.js 18 及以上。

```bash
node server.js
```

启动后：

- 本机访问：<http://localhost:3000>
- 手机访问：让手机和电脑连同一个 WiFi，在手机浏览器打开 `http://<电脑的局域网IP>:3000`
  （电脑 IP 可用 `ipconfig` / `ifconfig` / `ip addr` 查看）

可用环境变量 `PORT` 修改端口，例如 `PORT=8080 node server.js`。

## 💾 数据存储

所有数据保存在项目根目录的 `data.json` 文件中（首次写入时自动创建）。
该文件已加入 `.gitignore`，不会被提交。备份时复制这个文件即可。

## 🧩 接口一览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/dishes` | 获取全部菜品 |
| POST | `/api/dishes` | 新增菜品 `{ name, category }` |
| PUT | `/api/dishes/:id` | 修改菜品 `{ name?, category? }` |
| DELETE | `/api/dishes/:id` | 删除菜品（同时从订单中移除） |
| GET | `/api/orders?date=YYYY-MM-DD` | 获取某天三餐点单 |
| PUT | `/api/orders` | 保存某餐点单 `{ date, meal, items:[{dishId, qty}] }` |

## 📁 结构

```
.
├── server.js          # 后端：静态服务 + REST API + JSON 持久化
├── public/
│   ├── index.html     # 页面结构
│   ├── styles.css     # 移动端优先样式
│   └── app.js         # 前端逻辑
├── package.json
└── README.md
```
