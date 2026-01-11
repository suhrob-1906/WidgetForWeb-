# Render Deployment Guide - Secret Chat Widget 🚀

This guide will walk you through deploying your chat widget to Render. We will use **MongoDB Atlas** for the database and **Render** for the server and Redis.

## Prerequisites
1. A [GitHub](https://github.com/) account.
2. A [Render](https://render.com/) account.
3. A [MongoDB Atlas](https://www.mongodb.com/products/platform/atlas-database) account (Free Tier).

---

## Step 1: Prepare your Repository
1. Initialize a git repository in your project folder:
   ```powershell
   git init
   git add .
   git commit -m "Initial commit"
   ```
2. Create a new **private** repository on GitHub and push your code there.

---

## Step 2: Set up MongoDB Atlas (Database)
1. Log in to MongoDB Atlas and create a **Free Cluster**.
2. Go to **Database Access** -> **Add New Database User**. Use "Password" authentication.
3. Go to **Network Access** -> **Add IP Address** -> Select **Allow Access From Anywhere** (important for Render).
4. Go to **Clusters** -> **Connect** -> **Connect your application**.
5. Copy the **Connection String** (it looks like `mongodb+srv://...`). **Save this for later.**

---

## Step 3: Set up Redis on Render
1. Log in to [Render Dashboard](https://dashboard.render.com/).
2. Click **New +** -> **Redis**.
3. Name it `chat-redis`. Choose the **Free** plan if available (or use an external URL from Upstash).
4. Once created, copy the **Internal Redis URL** (e.g., `redis://red-xxxx:6379`).

---

## Step 4: Deploy the Web Service
1. Click **New +** -> **Blueprint**.
2. Connect your GitHub repository.
3. Render will detect the `render.yaml` file automatically.
4. It will ask for values for the following variables:
   - `MONGODB_URI`: Paste your MongoDB Atlas connection string (remember to replace `<password>` with your actual password).
   - `REDIS_URL`: Paste the Internal Redis URL from Step 3.
   - `JWT_SECRET`: Render will generate this automatically since `generateValue: true` is set.
   - `CORS_ORIGINS`: Set to `*` for now, or your website domain later.
5. Click **Apply**.

---

## Step 5: Verify Deployment
1. Wait for the build and deploy to finish in the Render dashboard.
2. Once "Live", click on the generated URL (e.g., `https://secret-chat-widget.onrender.com`).
3. You should see a "Not Found" JSON (this is normal as `/` is not defined, only `/admin` and `/api`).
4. Go to `https://your-app.onrender.com/admin` to access the admin panel.
5. Log in with `admin` / `admin123`.

---

## Step 6: Using the Widget on your Site
Update the `widget.js` script on your website to use the new URL:

```html
<script>
  window.CHAT_WIDGET_CONFIG = {
    apiUrl: 'https://your-app.onrender.com',
    socketUrl: 'https://your-app.onrender.com'
  };
</script>
<script src="https://your-app.onrender.com/widget.js"></script>
```

> [!IMPORTANT]
> Since Render's Free Tier "sleeps" after 15 minutes of inactivity, the first load of the widget might take ~30 seconds. For production use, consider Tier Starter.
