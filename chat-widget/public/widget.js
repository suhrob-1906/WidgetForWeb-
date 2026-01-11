/**
 * Chat Widget для встраивания на любой сайт
 * Использование: <script src="https://your-domain.com/widget.js"></script>
 */

(function () {
  'use strict';

  // Конфигурация (можно изменить через window.CHAT_WIDGET_CONFIG)
  const CONFIG = window.CHAT_WIDGET_CONFIG || {
    apiUrl: 'http://localhost:3000',
    socketUrl: 'http://localhost:3000'
  };

  // Состояние виджета
  let state = {
    isOpen: false,
    isAuthenticated: false,
    token: localStorage.getItem('chat_token'),
    user: null,
    chatId: null,
    messages: [],
    socket: null
  };

  // HTML шаблон виджета
  const widgetHTML = `
    <div id="chat-widget-container">
      <!-- Кнопка открытия -->
      <div id="chat-widget-button" class="chat-widget-button">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
        </svg>
        <span id="chat-widget-badge" class="chat-widget-badge hidden">0</span>
      </div>

      <!-- Окно чата -->
      <div id="chat-widget-window" class="chat-widget-window hidden">
        <!-- Заголовок -->
        <div class="chat-widget-header">
          <div>
            <div class="chat-widget-title">Support Chat</div>
            <div class="chat-widget-status">Online</div>
          </div>
          <button id="chat-widget-close" class="chat-widget-close-btn">×</button>
        </div>

        <!-- Форма авторизации -->
        <div id="chat-auth-form" class="chat-auth-form">
          <h3>Welcome!</h3>
          <p>Please login or register to start chat</p>
          
          <input type="text" id="auth-username" placeholder="Username" autocomplete="username" />
          <input type="password" id="auth-password" placeholder="Password" autocomplete="current-password" />
          
          <div id="auth-error" class="auth-error hidden"></div>
          
          <button id="auth-login-btn" class="chat-btn chat-btn-primary">Login</button>
          <button id="auth-register-btn" class="chat-btn chat-btn-secondary">Register</button>
        </div>

        <!-- Область сообщений -->
        <div id="chat-messages" class="chat-messages hidden"></div>

        <!-- Форма ввода -->
        <div id="chat-input-form" class="chat-input-form hidden">
          <input type="text" id="chat-input" placeholder="Type a message..." />
          <button id="chat-send-btn" class="chat-send-btn">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="22" y1="2" x2="11" y2="13"></line>
              <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
            </svg>
          </button>
        </div>
      </div>
    </div>
  `;

  // CSS стили (изолированные)
  const widgetCSS = `
    # chat-widget-container * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    }

    .chat-widget-button {
      position: fixed;
      bottom: 24px;
      right: 24px;
      width: 56px;
      height: 56px;
      background: #000;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(0,0,0,0.1);
      transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
      z-index: 999999;
      color: white;
    }

    .chat-widget-button:hover {
      transform: translateY(-2px);
      box-shadow: 0 6px 16px rgba(0,0,0,0.15);
    }

    .chat-widget-badge {
      position: absolute;
      top: -2px;
      right: -2px;
      background: #ff4d4f;
      color: white;
      border-radius: 50%;
      min-width: 18px;
      height: 18px;
      padding: 0 4px;
      font-size: 11px;
      font-weight: 600;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .chat-widget-badge.hidden {
      display: none;
    }

    .chat-widget-window {
      position: fixed;
      bottom: 96px;
      right: 24px;
      width: 360px;
      height: 550px;
      max-height: calc(100vh - 120px);
      background: #fff;
      border-radius: 16px;
      box-shadow: 0 12px 40px rgba(0,0,0,0.12);
      display: flex;
      flex-direction: column;
      z-index: 999999;
      overflow: hidden;
      border: 1px solid rgba(0,0,0,0.05);
      transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
    }

    .chat-widget-window.hidden {
      display: none;
      opacity: 0;
      transform: translateY(20px);
    }

    .chat-widget-header {
      background: #fff;
      color: #000;
      padding: 16px 20px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid #f0f0f0;
    }

    .chat-widget-title {
      font-weight: 600;
      font-size: 15px;
      letter-spacing: -0.01em;
    }

    .chat-widget-status {
      font-size: 11px;
      color: #52c41a;
      display: flex;
      align-items: center;
      gap: 4px;
      margin-top: 2px;
    }
    
    .chat-widget-status::before {
      content: "";
      width: 6px;
      height: 6px;
      background: currentColor;
      border-radius: 50%;
    }

    .chat-widget-close-btn {
      background: none;
      border: none;
      color: #999;
      font-size: 24px;
      cursor: pointer;
      line-height: 1;
      padding: 0;
      transition: color 0.2s;
    }
    
    .chat-widget-close-btn:hover {
      color: #000;
    }

    .chat-auth-form {
      flex: 1;
      display: flex;
      flex-direction: column;
      padding: 32px 24px;
      justify-content: center;
    }

    .chat-auth-form h3 {
      font-size: 20px;
      font-weight: 700;
      margin-bottom: 8px;
      color: #000;
      letter-spacing: -0.02em;
    }

    .chat-auth-form p {
      margin-bottom: 24px;
      color: #666;
      font-size: 14px;
    }

    .chat-auth-form input {
      width: 100%;
      padding: 12px 16px;
      margin-bottom: 12px;
      border: 1px solid #e8e8e8;
      border-radius: 8px;
      font-size: 14px;
      transition: border-color 0.2s;
    }

    .chat-auth-form input:focus {
      outline: none;
      border-color: #000;
    }

    .chat-btn {
      width: 100%;
      padding: 12px;
      border: none;
      border-radius: 8px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s;
    }

    .chat-btn-primary {
      background: #000;
      color: white;
      margin-bottom: 8px;
    }

    .chat-btn-primary:hover {
      background: #333;
    }

    .chat-btn-secondary {
      background: transparent;
      color: #666;
      border: 1px solid transparent;
    }

    .chat-btn-secondary:hover {
      color: #000;
    }

    .auth-error {
      color: #ff4d4f;
      margin-bottom: 12px;
      font-size: 13px;
    }

    .auth-error.hidden {
      display: none;
    }

    .chat-messages {
      flex: 1;
      overflow-y: auto;
      padding: 20px;
      background: #fff;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .chat-messages.hidden {
      display: none;
    }

    .chat-message {
      display: flex;
      flex-direction: column;
      max-width: 85%;
    }

    .chat-message.user {
      align-self: flex-end;
      align-items: flex-end;
    }

    .chat-message.admin {
      align-self: flex-start;
      align-items: flex-start;
    }

    .chat-message-bubble {
      padding: 10px 14px;
      border-radius: 14px;
      font-size: 14px;
      line-height: 1.4;
      word-wrap: break-word;
    }

    .chat-message.user .chat-message-bubble {
      background: #000;
      color: white;
      border-bottom-right-radius: 4px;
    }

    .chat-message.admin .chat-message-bubble {
      background: #f0f0f0;
      color: #1a1a1a;
      border-bottom-left-radius: 4px;
    }

    .chat-message-time {
      font-size: 10px;
      color: #aaa;
      margin-top: 4px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .chat-input-form {
      display: flex;
      padding: 16px 20px;
      background: #fff;
      border-top: 1px solid #f0f0f0;
      align-items: center;
      gap: 12px;
    }

    .chat-input-form.hidden {
      display: none;
    }

    .chat-input-form input {
      flex: 1;
      padding: 10px 0;
      border: none;
      font-size: 14px;
      background: transparent;
    }

    .chat-input-form input:focus {
      outline: none;
    }

    .chat-send-btn {
      background: none;
      border: none;
      color: #000;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 4px;
      transition: transform 0.2s;
    }

    .chat-send-btn:hover {
      transform: scale(1.1);
    }
    
    .chat-send-btn:disabled {
      color: #ccc;
      cursor: not-allowed;
    }

    @media (max-width: 480px) {
      .chat-widget-window {
        width: 100%;
        height: 100%;
        max-height: 100%;
        bottom: 0;
        right: 0;
        border-radius: 0;
      }
    }
  `;

  // Инициализация виджета
  function init() {
    // Добавление стилей
    const style = document.createElement('style');
    style.textContent = widgetCSS;
    document.head.appendChild(style);

    // Добавление HTML
    const container = document.createElement('div');
    container.innerHTML = widgetHTML;
    document.body.appendChild(container);

    // Привязка событий
    bindEvents();

    // Автоматическая авторизация если есть токен
    if (state.token) {
      autoAuth();
    }
  }

  // Привязка событий
  function bindEvents() {
    document.getElementById('chat-widget-button').addEventListener('click', toggleWidget);
    document.getElementById('chat-widget-close').addEventListener('click', toggleWidget);
    document.getElementById('auth-login-btn').addEventListener('click', () => handleAuth('login'));
    document.getElementById('auth-register-btn').addEventListener('click', () => handleAuth('register'));
    document.getElementById('chat-send-btn').addEventListener('click', sendMessage);

    document.getElementById('chat-input').addEventListener('keypress', (e) => {
      if (e.key === 'Enter') sendMessage();
    });

    document.getElementById('auth-password').addEventListener('keypress', (e) => {
      if (e.key === 'Enter') handleAuth('login');
    });
  }

  // Переключение виджета
  function toggleWidget() {
    state.isOpen = !state.isOpen;
    const window = document.getElementById('chat-widget-window');
    window.classList.toggle('hidden', !state.isOpen);
  }

  // Автоматическая авторизация
  async function autoAuth() {
    try {
      const response = await fetch(`${CONFIG.apiUrl}/api/chats/my`, {
        headers: { 'Authorization': `Bearer ${state.token}` }
      });

      if (response.ok) {
        const chat = await response.json();
        state.isAuthenticated = true;
        state.chatId = chat.id || chat._id;
        showChat();
        connectSocket();
        loadMessages();
      } else {
        localStorage.removeItem('chat_token');
        state.token = null;
      }
    } catch (error) {
      console.error('Auto auth failed:', error);
    }
  }

  // Обработка авторизации
  async function handleAuth(mode) {
    const username = document.getElementById('auth-username').value.trim();
    const password = document.getElementById('auth-password').value;
    const errorEl = document.getElementById('auth-error');

    if (!username || !password) {
      showError('Please fill all fields');
      return;
    }

    try {
      const response = await fetch(`${CONFIG.apiUrl}/api/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });

      const data = await response.json();

      if (response.ok) {
        state.token = data.token;
        state.user = data.user;
        state.isAuthenticated = true;
        localStorage.setItem('chat_token', data.token);

        // Получение chatId
        const chatResponse = await fetch(`${CONFIG.apiUrl}/api/chats/my`, {
          headers: { 'Authorization': `Bearer ${state.token}` }
        });
        const chat = await chatResponse.json();
        state.chatId = chat.id || chat._id;

        showChat();
        connectSocket();
        loadMessages();
      } else {
        showError(data.error || 'Authentication failed');
      }
    } catch (error) {
      showError('Connection error. Please try again.');
    }
  }

  // Показать ошибку
  function showError(message) {
    const errorEl = document.getElementById('auth-error');
    errorEl.textContent = message;
    errorEl.classList.remove('hidden');
  }

  // Показать чат
  function showChat() {
    document.getElementById('chat-auth-form').classList.add('hidden');
    document.getElementById('chat-messages').classList.remove('hidden');
    document.getElementById('chat-input-form').classList.remove('hidden');
  }

  // Подключение WebSocket
  function connectSocket() {
    if (!window.io) {
      console.warn('Socket.IO library not loaded yet, retrying in 500ms...');
      setTimeout(connectSocket, 500);
      return;
    }

    if (state.socket) {
      state.socket.disconnect();
    }

    state.socket = io(CONFIG.socketUrl, {
      auth: { token: state.token }
    });

    state.socket.on('connected', (data) => {
      console.log('WebSocket connected and ready');
    });

    state.socket.on('new_message', (message) => {
      addMessageToUI(message);
    });

    state.socket.on('error', (err) => {
      console.error('Socket error:', err);
    });

    state.socket.on('connect_error', (err) => {
      console.error('Connection error:', err.message);
    });
  }

  // Загрузка сообщений
  async function loadMessages() {
    try {
      const response = await fetch(`${CONFIG.apiUrl}/api/chats/${state.chatId}/messages`, {
        headers: { 'Authorization': `Bearer ${state.token}` }
      });

      if (response.ok) {
        const messages = await response.json();
        state.messages = messages;
        renderMessages();
      }
    } catch (error) {
      console.error('Failed to load messages:', error);
    }
  }

  // Отрисовка сообщений
  function renderMessages() {
    const container = document.getElementById('chat-messages');
    container.innerHTML = '';
    state.messages.forEach(msg => {
      // Ensure we don't duplicate messages
      const existing = document.querySelector(`[data-id="${msg.id || msg._id}"]`);
      if (!existing) {
        addMessageToUI(msg, false);
      }
    });
  }

  // Добавление сообщения в UI
  function addMessageToUI(message, shouldScroll = true) {
    const container = document.getElementById('chat-messages');

    // Check for duplicates in UI
    const msgId = message.id || message._id;
    if (document.querySelector(`[data-id="${msgId}"]`)) {
      return;
    }

    const messageEl = document.createElement('div');
    messageEl.className = `chat-message ${message.sender.toLowerCase()}`;
    messageEl.setAttribute('data-id', msgId);

    const time = new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    messageEl.innerHTML = `
      <div class="chat-message-bubble">${escapeHtml(message.text)}</div>
      <div class="chat-message-time">${time}</div>
    `;

    container.appendChild(messageEl);

    if (shouldScroll) {
      container.scrollTop = container.scrollHeight;
    }
  }

  // Отправка сообщения
  function sendMessage() {
    const input = document.getElementById('chat-input');
    const text = input.value.trim();

    if (!text || !state.socket) return;

    state.socket.emit('send_message', {
      chatId: state.chatId,
      text
    });

    input.value = '';
  }

  // Экранирование HTML
  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  // Запуск при загрузке страницы
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Подключение Socket.IO библиотеки
  if (!window.io) {
    const script = document.createElement('script');
    script.src = 'https://cdn.socket.io/4.6.1/socket.io.min.js';
    script.async = true;
    document.head.appendChild(script);
  }

})();