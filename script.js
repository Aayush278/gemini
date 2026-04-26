// DOM Elements
const chatInput = document.getElementById('chat-input');
const sendBtn = document.getElementById('send-btn');
const messagesWrapper = document.getElementById('messages-wrapper');
const welcomeScreen = document.getElementById('welcome-screen');
const chatContainer = document.getElementById('chat-container');
const newChatBtn = document.getElementById('new-chat-btn');
const settingsBtn = document.getElementById('settings-btn');
const apiModal = document.getElementById('api-modal');
const closeModalBtn = document.getElementById('close-modal');
const saveApiKeyBtn = document.getElementById('save-api-key');
const apiKeyInput = document.getElementById('api-key-input');
const toggleSidebarBtn = document.getElementById('toggle-sidebar');
const sidebar = document.querySelector('.sidebar');

// State
let apiKey = localStorage.getItem('groq_api_key') || '';
let chatHistory = [];
let isGenerating = false;

// Initialize
function init() {
    // Set marked options for markdown parsing
    marked.setOptions({
        breaks: true,
        gfm: true
    });

    if (!apiKey) {
        showApiModal();
    } else {
        apiKeyInput.value = apiKey;
    }

    setupEventListeners();
}

// Event Listeners
function setupEventListeners() {
    // Auto-resize textarea
    chatInput.addEventListener('input', function() {
        this.style.height = 'auto';
        this.style.height = (this.scrollHeight) + 'px';
        
        if (this.value.trim() !== '') {
            sendBtn.classList.remove('disabled');
        } else {
            sendBtn.classList.add('disabled');
        }
    });

    // Handle enter key to send
    chatInput.addEventListener('keydown', function(e) {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSend();
        }
    });

    sendBtn.addEventListener('click', handleSend);
    newChatBtn.addEventListener('click', startNewChat);
    
    // Settings & Modal
    settingsBtn.addEventListener('click', showApiModal);
    closeModalBtn.addEventListener('click', hideApiModal);
    
    // Close modal on click outside
    apiModal.addEventListener('click', (e) => {
        if (e.target === apiModal) {
            hideApiModal();
        }
    });

    saveApiKeyBtn.addEventListener('click', () => {
        const key = apiKeyInput.value.trim();
        if (key) {
            apiKey = key;
            localStorage.setItem('groq_api_key', key);
            hideApiModal();
        }
    });

    // Mobile sidebar toggle
    toggleSidebarBtn.addEventListener('click', () => {
        sidebar.classList.toggle('active');
    });
}

// Helper for suggestion cards
window.setInput = function(text) {
    chatInput.value = text;
    chatInput.style.height = 'auto';
    chatInput.style.height = (chatInput.scrollHeight) + 'px';
    sendBtn.classList.remove('disabled');
    chatInput.focus();
};

// Modal functions
function showApiModal() {
    apiModal.classList.add('active');
}

function hideApiModal() {
    // Only hide if we have a key
    if (apiKey) {
        apiModal.classList.remove('active');
    } else {
        alert("Please enter an API key to continue.");
    }
}

function startNewChat() {
    chatHistory = [];
    welcomeScreen.classList.remove('hidden');
    messagesWrapper.classList.add('hidden');
    messagesWrapper.innerHTML = '';
    chatInput.value = '';
    chatInput.style.height = 'auto';
    sendBtn.classList.add('disabled');
}

// Handle sending message
async function handleSend() {
    if (isGenerating) return;
    
    const message = chatInput.value.trim();
    if (!message) return;

    if (!apiKey) {
        showApiModal();
        return;
    }

    // Update UI
    chatInput.value = '';
    chatInput.style.height = 'auto';
    sendBtn.classList.add('disabled');
    welcomeScreen.classList.add('hidden');
    messagesWrapper.classList.remove('hidden');

    // Add user message
    addMessageToUI(message, 'user');
    
    // Add loading indicator
    const loaderId = addLoaderToUI();
    
    // Scroll to bottom
    scrollToBottom();

    // Prepare history format for Groq API
    const messages = chatHistory.map(msg => ({
        role: msg.role === 'user' ? 'user' : 'assistant',
        content: msg.content
    }));
    
    // Add current message
    messages.push({
        role: 'user',
        content: message
    });

    // Save to local history
    chatHistory.push({ role: 'user', content: message });
    isGenerating = true;

    try {
        const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                model: "openai/gpt-oss-120b",
                messages: messages,
                temperature: 1,
                max_completion_tokens: 8192,
                top_p: 1,
                stream: true
            })
        });

        if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            console.error('API Error:', data);
            let errorMsg = data.error?.message || 'An error occurred while communicating with the API.';
            
            if (response.status === 401 || (response.status === 400 && errorMsg.includes('API key'))) {
                errorMsg = 'Invalid API Key. Please check your settings.';
                apiKey = '';
                localStorage.removeItem('groq_api_key');
            }
            
            document.getElementById(loaderId)?.remove();
            addMessageToUI(`**Error:** ${errorMsg}`, 'bot');
            isGenerating = false;
            scrollToBottom();
            return;
        }

        // Remove loader
        document.getElementById(loaderId)?.remove();

        // Create empty message for streaming
        const msgId = 'msg-' + Date.now();
        const messageDiv = document.createElement('div');
        messageDiv.className = 'message bot';
        messageDiv.id = msgId;
        messageDiv.innerHTML = `
            <div class="avatar">
                <span class="material-symbols-rounded" style="font-size: 20px;">sparkles</span>
            </div>
            <div class="message-content"></div>
        `;
        messagesWrapper.appendChild(messageDiv);
        const contentDiv = messageDiv.querySelector('.message-content');

        let fullContent = "";
        const reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8");

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            
            const chunk = decoder.decode(value, { stream: true });
            const lines = chunk.split('\n');
            
            for (const line of lines) {
                if (line.trim() === '') continue;
                if (line.startsWith('data: ')) {
                    const dataStr = line.substring(6).trim();
                    if (dataStr === '[DONE]') continue;
                    
                    try {
                        const data = JSON.parse(dataStr);
                        const delta = data.choices[0].delta?.content || "";
                        fullContent += delta;
                        contentDiv.innerHTML = marked.parse(fullContent);
                        scrollToBottom();
                    } catch (e) {
                        // Incomplete chunk, ignore
                    }
                }
            }
        }

        chatHistory.push({ role: 'bot', content: fullContent });

    } catch (error) {
        console.error('Fetch Error:', error);
        document.getElementById(loaderId)?.remove();
        addMessageToUI(`**Error:** Failed to connect to the Groq API. Check your internet connection.`, 'bot');
    } finally {
        isGenerating = false;
        scrollToBottom();
    }
}

function addMessageToUI(content, sender) {
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${sender}`;
    
    let avatarHTML = '';
    if (sender === 'user') {
        avatarHTML = `<div class="avatar">U</div>`;
    } else {
        avatarHTML = `
            <div class="avatar">
                <span class="material-symbols-rounded" style="font-size: 20px;">sparkles</span>
            </div>
        `;
    }

    // Parse markdown for bot messages
    let parsedContent = content;
    if (sender === 'bot') {
        parsedContent = marked.parse(content);
    }

    messageDiv.innerHTML = `
        ${avatarHTML}
        <div class="message-content">
            ${sender === 'bot' ? parsedContent : escapeHTML(content)}
        </div>
    `;
    
    messagesWrapper.appendChild(messageDiv);
}

function addLoaderToUI() {
    const id = 'loader-' + Date.now();
    const loaderDiv = document.createElement('div');
    loaderDiv.className = `message bot`;
    loaderDiv.id = id;
    
    loaderDiv.innerHTML = `
        <div class="avatar">
            <span class="material-symbols-rounded" style="font-size: 20px;">sparkles</span>
        </div>
        <div class="message-content">
            <div class="loader">
                <div class="loader-dot"></div>
                <div class="loader-dot"></div>
                <div class="loader-dot"></div>
            </div>
        </div>
    `;
    
    messagesWrapper.appendChild(loaderDiv);
    return id;
}

function scrollToBottom() {
    chatContainer.scrollTop = chatContainer.scrollHeight;
}

function escapeHTML(str) {
    return str
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;")
        .replace(/\n/g, "<br>");
}

// Start app
init();
