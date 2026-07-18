# Signal Clone: Premium Real-Time Chat Application

A high-performance, real-time messaging application inspired by Signal, built with a modern tech stack and featuring a stunning glassmorphic UI. This project supports direct messaging, real-time typing indicators, read receipts, and comprehensive group chat administration.

![Signal Clone Screenshot](https://upload.wikimedia.org/wikipedia/commons/thumb/c/c3/Python-logo-notext.svg/200px-Python-logo-notext.svg.png) *(Note: Replace with actual screenshot)*

## ✨ Key Features

- **Real-Time WebSockets**: Instant message delivery, live typing indicators ("User is typing..."), and live read receipts (✓✓).
- **Advanced Group Chats**: Create groups with multiple members. The creator is assigned as **Admin**. Admins can add/remove members, and anyone can voluntarily leave the group.
- **"Delete for Everyone"**: Send a message by mistake? Click the delete icon to instantly wipe it from the database. Via WebSockets, it vanishes from the recipient's screen in real-time.
- **Rich Media Parsing**: Send direct links to images or GIFs, and the app automatically renders them inline as beautiful, rounded media bubbles.
- **Glassmorphic UI**: A premium, frosted-glass aesthetic with dynamic gradient backgrounds, translucent panels, elevated chips, and smooth CSS animations.
- **Dark Mode Toggle**: Sleek manual toggle switch to seamlessly shift between Light and Dark mode, with state persisted in `localStorage`.
- **E2E Encryption UI**: Realistic encrypted UI placeholders and security banners simulating an end-to-end encrypted environment.

## 🚀 Tech Stack

### Frontend (Client)
- **Framework**: Next.js (React)
- **Styling**: Pure CSS (Glassmorphism, CSS Variables)
- **Real-Time**: Native WebSocket API

### Backend (Server)
- **Framework**: FastAPI (Python)
- **Database**: SQLite (Local) / PostgreSQL (Production)
- **ORM**: SQLAlchemy
- **Real-Time**: FastAPI WebSockets Manager

## 🛠️ Local Development Setup

### 1. Backend Setup
```bash
cd backend
python -m venv venv
source venv/bin/activate # On Windows use: venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload
```
*The FastAPI server will run on `http://localhost:8000`.*

### 2. Frontend Setup
```bash
cd frontend
npm install
npm run dev
```
*The Next.js client will run on `http://localhost:3000`.*

## 🐳 Docker Deployment

You can spin up the entire application stack (Frontend, Backend, and a persistent PostgreSQL database) using Docker Compose:

```bash
docker-compose up --build -d
```
Access the application at `http://localhost:3000`.

## 🌐 Production Deployment (Vercel + Render)

This application is configured for easy deployment:
1. **Database**: Spin up a free PostgreSQL instance on [Render](https://render.com) or [Neon](https://neon.tech).
2. **Backend**: Host the `backend` folder as a Python Web Service on Render. Add your `DATABASE_URL` environment variable.
3. **Frontend**: Import the `frontend` folder to [Vercel](https://vercel.com). Add the following Environment Variables during setup:
   - `NEXT_PUBLIC_API_URL=https://your-backend.onrender.com/api`
   - `NEXT_PUBLIC_WS_URL=wss://your-backend.onrender.com/ws`

## 🤝 Contributing
Pull requests are welcome. For major changes, please open an issue first to discuss what you would like to change.

## 📝 License
This project is licensed under the MIT License.
