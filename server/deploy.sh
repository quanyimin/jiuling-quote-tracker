#!/bin/bash
# ============================================
# 九夌报价系统 - 一键部署到 Railway
# ============================================
set -e

echo "🚀 九夌报价系统部署脚本"
echo "================================"
echo ""

# 1. Check prerequisites
echo "📋 检查依赖..."
command -v git >/dev/null 2>&1 || { echo "✗ 需要安装 git"; exit 1; }
command -v node >/dev/null 2>&1 || { echo "✗ 需要安装 Node.js"; exit 1; }
echo "  ✔ git: $(git --version)"
echo "  ✔ node: $(node --version)"
echo ""

# 2. Git setup
REPO="jiuling-quote-tracker"
REMOTE="https://github.com/quanyimin/$REPO.git"

echo "📦 初始化 Git 仓库..."
cd "$(dirname "$0")/.."
if [ -d ".git" ]; then
  echo "  ✔ 已存在 git 仓库"
else
  git init
  echo "  ✔ git init"
fi

# Check if remote exists
if git remote get-url origin >/dev/null 2>&1; then
  echo "  ✔ 远程仓库已配置"
else
  git remote add origin "$REMOTE"
  echo "  ✔ 添加远程仓库: $REMOTE"
fi

# 3. Create GitHub repo if needed
echo ""
echo "🌐 检查 GitHub 仓库..."
if gh repo view "quanyimin/$REPO" >/dev/null 2>&1; then
  echo "  ✔ 仓库已存在: quanyimin/$REPO"
else
  echo "  ⚠ 仓库不存在，正在创建..."
  gh repo create "quanyimin/$REPO" --public --description "九夌电器报价系统 · 含客户跟踪后台"
fi

# 4. Push
echo ""
echo "📤 推送代码..."
git add .
git commit -m "九夌报价系统 v1.0 - 含客户跟踪后台" || true
git push -u origin main || git push -u origin master

# 5. Deploy to Railway
echo ""
echo "⛵ 部署到 Railway..."
if command -v railway >/dev/null 2>&1; then
  railway login
  railway init
  railway up
  echo ""
  echo "✅ 部署完成！"
else
  echo ""
  echo "================================"
  echo "✅ 代码已推送到 GitHub！"
  echo ""
  echo "下一步：部署到 Railway"
  echo "------------------------"
  echo "1. 打开 https://railway.app/login"
  echo "2. 用 GitHub 账号登录"
  echo "3. 点击 'New Project' → 'Deploy from GitHub repo'"
  echo "4. 选择 quanyimin/$REPO"
  echo "5. Railway 自动部署"
  echo ""
  echo "部署后 Railway 会分配一个 *.railway.app 域名"
  echo "也可以绑定你自己的域名"
  echo "================================"
fi
