/**
 * Admin Panel JavaScript
 */

const API_URL = window.location.origin;

// Состояние
const state = {
  token: localStorage.getItem('admin_token'),
  user: null,
  chats: [],
  activeChat: null,
  messages: [],
  socket: null
};

// Инициализация
document.addEventListener('DOMContentLoaded', () => {
  if (state.token) {
    autoLogin();
  }

  // События
  document.getElementById('login-btn').addEventListener('click', handleLogin);
  document.getElementById('admin-password').addEventListener('keypress', (e) => {
    if (e.key === 'Enter') handleLogin();
  });
  document.getElementById('logout-btn').addEventListener('click', handleLogout);
  document.getElementById('send-message-btn').addEventListener('click', sendMessage);
  document.getElementById('message-input').addEventListener('keypress', (e) => {
    if (e.key === 'Enter') sendMessage();
  });
});

// Автоматический вход
async function autoLogin() {
  try {
    const response = await fetch(`${API_URL}/api/chats/all`, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });

    if (response.ok) {
      showAdminPanel();
      loadChats();
      connectSocket();
    } else {
      localStorage.removeItem('admin_token');
      state.token = null;
    }
  } catch (error) {
    console.error('Auto login failed:', error);
  }
}

// Обработка входа
async function handleLogin() {
  const username = document.getElementById('admin-username').value.trim();
  const password = document.getElementById('admin-password').value;
  const errorEl = document.getElementById('login-error');

  errorEl.classList.add('hidden');

  if (!username || !password) {
    showError('Please fill all fields');
    return;
  }

  try {
    const response = await fetch(`${API_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });

    const data = await response.json();

    if (response.ok) {
      if (data.user.role !== 'ADMIN') {
        showError('Admin access required');
        return;
      }

      state.token = data.token;
      state.user = data.user;
      localStorage.setItem('admin_token', data.token);

      showAdminPanel();
      loadChats();
      connectSocket();
    } else {
      showError(data.error || 'Login failed');
    }
  } catch (error) {
    showError('Connection error. Please try again.');
  }
}

// Показать ошибку
function showError(message) {
  const errorEl = document.getElementById('login-error');
  errorEl.textContent = message;
  errorEl.classList.remove('hidden');
}

// Показать админ панель
function showAdminPanel() {
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('admin-panel').classList.remove('hidden');
  document.getElementById('admin-username-display').textContent = state.user?.username || 'Admin';
}

// Выход
function handleLogout() {
  localStorage.removeItem('admin_token');
  state.token = null;
  state.user = null;
  state.chats = [];
  state.activeChat = null;
  if (state.socket) {
    state.socket.disconnect();
  }
  location.reload();
}

// Загрузка чатов
async function loadChats() {
  try {
    const response = await fetch(`${API_URL}/api/chats/all`, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });

    if (response.ok) {
      state.chats = await response.json();
      renderChats();
    }
  } catch (error) {
    console.error('Failed to load chats:', error);
  }
}

// Отрисовка списка чатов
function renderChats() {
  const container = document.getElementById('chats-list');

  if (state.chats.length === 0) {
    container.innerHTML = '<div style="padding: 20px; text-align: center; color: #9ca3af;">No chats yet</div>';
    return;
  }

  container.innerHTML = state.chats.map(chat => {
    const time = chat.last_message_time ? formatTime(chat.last_message_time) : '';
    const preview = chat.last_message || 'No messages yet';
    const isActive = state.activeChat?.id === chat.id;

    return `
      <div class="chat-item ${isActive ? 'active' : ''}" data-chat-id="${chat.id}">
        <div class="chat-item-header">
          <span class="chat-item-username">${escapeHtml(chat.username)}</span>
          <span class="chat-item-time">${time}</span>
        </div>
        <div class="chat-item-preview">${escapeHtml(preview)}</div>
      </div>
    `;
  }).join('');

  // Привязка событий клика
  container.querySelectorAll('.chat-item').forEach(item => {
    item.addEventListener('click', () => {
      const chatId = item.dataset.chatId;
      openChat(chatId);
    });
  });
}

// Открытие чата
async function openChat(chatId) {
  const chat = state.chats.find(c => c.id === chatId);
  if (!chat) return;

  state.activeChat = chat;

  // Обновление UI
  renderChats(); // Обновить список чатов (выделение активного)
  document.getElementById('chat-empty').classList.add('hidden');
  document.getElementById('chat-active').classList.remove('hidden');
  document.getElementById('active-chat-username').textContent = chat.username;
  document.getElementById('active-chat-info').textContent = `User ID: ${chat.user_id} • ${chat.message_count} messages`;

  // Присоединение к комнате чата
  if (state.socket) {
    state.socket.emit('join_chat', chatId);
  }

  // Загрузка сообщений
  await loadMessages(chatId);
}

// Загрузка сообщений
async function loadMessages(chatId) {
  try {
    const response = await fetch(`${API_URL}/api/chats/${chatId}/messages`, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });

    if (response.ok) {
      state.messages = await response.json();
      renderMessages();
    }
  } catch (error) {
    console.error('Failed to load messages:', error);
  }
}

// Отрисовка сообщений
function renderMessages() {
  const container = document.getElementById('messages-container');
  container.innerHTML = '';

  state.messages.forEach(msg => {
    addMessageToUI(msg, false);
  });

  container.scrollTop = container.scrollHeight;
}

// Добавление сообщения в UI
function addMessageToUI(message, shouldScroll = true) {
  // Проверка дубликатов
  if (state.messages.find(m => m.id === message.id)) {
    return;
  }
  state.messages.push(message);

  const container = document.getElementById('messages-container');
  const messageEl = document.createElement('div');
  messageEl.className = `message ${message.sender.toLowerCase()}`;

  const time = formatTime(message.created_at);

  messageEl.innerHTML = `
    <div class="message-bubble">${escapeHtml(message.text)}</div>
    <div class="message-time">${time}</div>
  `;

  container.appendChild(messageEl);

  if (shouldScroll) {
    container.scrollTop = container.scrollHeight;
  }
}

// Отправка сообщения
function sendMessage() {
  if (!state.activeChat) return;

  const input = document.getElementById('message-input');
  const text = input.value.trim();

  if (!text) return;

  state.socket.emit('send_message', {
    chatId: state.activeChat.id,
    text
  });

  input.value = '';
}

// Подключение WebSocket
function connectSocket() {
  if (state.socket) {
    state.socket.disconnect();
  }

  state.socket = io(API_URL, {
    auth: { token: state.token }
  });

  state.socket.on('connect', () => {
    console.log('WebSocket connected');
  });

  state.socket.on('connected', (data) => {
    console.log('WebSocket authenticated and ready');
  });

  state.socket.on('connect_error', (err) => {
    console.error('WebSocket connection error:', err.message);
  });

  state.socket.on('new_message', (message) => {
    // Обновление списка чатов
    loadChats();

    // Если сообщение из активного чата - добавить его
    if (state.activeChat && message.chat_id === state.activeChat.id) {
      addMessageToUI(message);
    }
  });

  state.socket.on('disconnect', () => {
    console.log('WebSocket disconnected');
  });
}

// Форматирование времени
function formatTime(timestamp) {
  const date = new Date(timestamp);
  const now = new Date();
  const diff = now - date;

  // Если сегодня - показать только время
  if (diff < 86400000 && date.getDate() === now.getDate()) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  // Если вчера
  if (diff < 172800000 && date.getDate() === now.getDate() - 1) {
    return 'Yesterday';
  }

  // Иначе - дата
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

// Экранирование HTML
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}