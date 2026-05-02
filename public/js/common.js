async function getSession() {
    try {
        const response = await fetch('/api/session');
        return await response.json();
    } catch (error) {
        console.error('获取会话失败:', error);
        return { loggedIn: false };
    }
}

async function logout() {
    try {
        await fetch('/api/logout', { method: 'POST' });
        const session = await getSession();
        if (session.loggedIn && session.user.isAdmin) {
            window.location.href = 'admin-login.html';
        } else {
            window.location.href = 'index.html';
        }
    } catch (error) {
        console.error('登出失败:', error);
    }
}

function showMessage(message, type) {
    const messageDiv = document.getElementById('message');
    if (messageDiv) {
        messageDiv.innerHTML = `<div class="message ${type}">${message}</div>`;
        setTimeout(() => {
            messageDiv.innerHTML = '';
        }, 3000);
    }
}

function formatDate(dateString) {
    const date = new Date(dateString);
    return date.toLocaleDateString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
    });
}
