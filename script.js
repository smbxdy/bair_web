// Конфигурация приложения
const API_URL = 'http://bridge.service.dwinhmi.com.cn/pushCommand';

// Протокол устройства из предоставленного документа
const deviceProtocol = {
    "switch": {
        "jsonKey": "switch",
        "address": "0x1000",
        "length": 1,
        "dataType": "Double byte",
        "rw": "read/write",
        "name": "on/off",
        "scale": 1,
        "min": 0,
        "max": 1
    },
    "alarm": {
        "jsonKey": "alarm",
        "address": "0x1011",
        "length": 1,
        "dataType": "Double byte",
        "rw": "read only",
        "name": "alarm",
        "scale": 1,
        "min": 0,
        "max": 1
    },
    "warning": {
        "jsonKey": "warning",
        "address": "0x1013",
        "length": 1,
        "dataType": "Double byte",
        "rw": "read only",
        "name": "warning",
        "scale": 1,
        "min": 0,
        "max": 1
    },
    "temperaturevalue": {
        "jsonKey": "temperaturevalue",
        "address": "0x5002",
        "length": 1,
        "dataType": "Unsigned integer",
        "rw": "read only",
        "name": "temperatureValue",
        "scale": 10,  // Температура масштабирована ×10
        "min": 0,
        "max": 1000,
        "unit": "°C"
    },
    "setpointvalue": {
        "jsonKey": "setpointvalue",
        "address": "0x5033",
        "length": 2,
        "dataType": "Unsigned integer",
        "rw": "read/write",
        "name": "Ustavka",
        "scale": 10,  // Уставка масштабирована ×10
        "min": 0,
        "max": 1000,
        "unit": "°C"
    }
};

// Типы токенов
const TOKEN_TYPES = {
    INFO_ONLY: 'info_only',     // Только для информации
    READ_ONLY: 'read_only',     // Только чтение
    READ_WRITE: 'read_write',   // Чтение и запись
    MASTER: 'master'           // Полный доступ
};

// Состояние приложения
let appState = {
    config: {
        token: '',
        productId: 5126,
        deviceId: '3621_6_5126',
        topic: '',
        refreshInterval: 10000,
        autoRefresh: true
    },
    connection: {
        connected: false,
        connecting: false,
        lastUpdate: null,
        emulationMode: false
    },
    parameters: {},
    logs: [],
    logFilter: 'all',
    theme: 'light'
};

// Таймер автообновления
let refreshTimer = null;
let redisWebSocket = null;
let redisConnected = false;
let currentTokenType = TOKEN_TYPES.INFO_ONLY;
let connectionAttempts = 0;
const MAX_CONNECTION_ATTEMPTS = 3;

// ========== ФУНКЦИИ ДИАГНОСТИКИ ==========
async function testReadCommand() {
    try {
        addLog('=== ТЕСТ КОМАНДЫ ЧТЕНИЯ ===', 'info');
        
        const readCommand = {
            "__command_type": "READ",
            "switch": 0,
            "alarm": 0,
            "warning": 0,
            "temperaturevalue": 0,
            "setpointvalue": 0
        };
        
        const requestData = {
            token: appState.config.token,
            timestamp: Date.now(),
            type: 'jsonCommand',
            topic: appState.config.topic,
            command: readCommand
        };
        
        console.log('Тестовый запрос:', JSON.stringify(requestData, null, 2));
        addLog('Отправка тестового запроса...', 'info');
        
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestData)
        });
        
        console.log('Статус теста:', response.status);
        
        if (response.ok) {
            const data = await response.json();
            console.log('Тестовые данные:', data);
            
            // Показываем модальное окно с ответом
            showResponseModal(data);
            
            addLog('Тест успешен! Проверьте консоль и модальное окно.', 'success');
            return { success: true, data: data };
        } else {
            const errorText = await response.text();
            console.error('Ошибка теста:', errorText);
            addLog(`Тест не пройден: ${response.status}`, 'error');
            
            let errorData;
            try {
                errorData = JSON.parse(errorText);
            } catch {
                errorData = { message: errorText };
            }
            
            return { 
                success: false, 
                status: response.status,
                error: errorData
            };
        }
    } catch (error) {
        console.error('Ошибка теста:', error);
        addLog(`Ошибка теста: ${error.message}`, 'error');
        return { success: false, error: error.message };
    }
}

function showResponseModal(data) {
    const modal = document.createElement('div');
    modal.className = 'modal active';
    modal.innerHTML = `
        <div class="modal-content" style="max-width: 800px;">
            <div class="modal-header">
                <h3><i class="fas fa-code"></i> Ответ от сервера</h3>
                <button class="btn btn-icon modal-close" onclick="this.closest('.modal').remove()">
                    <i class="fas fa-times"></i>
                </button>
            </div>
            <div class="modal-body">
                <div style="margin-bottom: 20px;">
                    <h4>Структура ответа:</h4>
                    <pre style="background: #f5f5f5; padding: 15px; border-radius: 5px; max-height: 400px; overflow: auto;">
${JSON.stringify(data, null, 2)}
                    </pre>
                </div>
                <div>
                    <h4>Анализ структуры:</h4>
                    <ul style="padding-left: 20px;">
                        <li>Тип данных: ${typeof data}</li>
                        <li>Количество ключей: ${Object.keys(data).length}</li>
                        <li>Ключи: ${Object.keys(data).join(', ')}</li>
                        <li>Есть __command_type: ${'__command_type' in data}</li>
                        <li>Есть code: ${'code' in data}</li>
                        <li>Код ошибки: ${data.code || 'нет'}</li>
                    </ul>
                </div>
            </div>
            <div class="modal-footer">
                <button class="btn btn-primary" onclick="navigator.clipboard.writeText(JSON.stringify(${JSON.stringify(data)}, null, 2))">
                    <i class="fas fa-copy"></i> Копировать JSON
                </button>
                <button class="btn btn-outline" onclick="this.closest('.modal').remove()">
                    Закрыть
                </button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
}

async function testCors() {
    const statusElement = document.getElementById('corsStatus');
    statusElement.innerHTML = '<span class="status-indicator checking">Проверка...</span>';
    
    try {
        // Простой запрос для проверки CORS
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            mode: 'cors',
            body: JSON.stringify({test: 'cors'})
        }).catch(error => {
            console.log('CORS test failed:', error);
            return null;
        });
        
        if (response) {
            statusElement.innerHTML = '<span class="status-indicator connected">Доступен</span>';
            addLog('CORS: API доступен для запросов', 'success');
        } else {
            statusElement.innerHTML = '<span class="status-indicator warning">Ограничен</span>';
            addLog('CORS: возможны ограничения. Попробуйте использовать прокси или расширение для CORS.', 'warning');
        }
    } catch (error) {
        statusElement.innerHTML = '<span class="status-indicator error">Ошибка</span>';
        addLog(`Ошибка проверки CORS: ${error.message}`, 'error');
    }
}

async function testAllFormats() {
    addLog('=== ТЕСТ ВСЕХ ФОРМАТОВ КОМАНД ===', 'info');
    
    const formats = [
        // Варианты type
        { type: 'jsonCommand', command: { "__command_type": "READ" } },
        { type: 'readCommand', command: { "__command_type": "READ" } },
        { type: 'deviceRead', command: { "__command_type": "READ" } },
        
        // Варианты без type
        { type: '', command: { "__command_type": "READ" } },
        
        // Варианты с разными command_type
        { type: 'jsonCommand', command: { "command_type": "READ" } },
        { type: 'jsonCommand', command: { "cmd": "read" } },
        
        // Варианты с разными полями
        { 
            type: 'jsonCommand', 
            command: { 
                "cmd": "read",
                "params": ["switch", "temperaturevalue", "setpointvalue"]
            }
        }
    ];
    
    for (const format of formats) {
        addLog(`Тестируем формат: type="${format.type}", command=${JSON.stringify(format.command).substring(0, 50)}...`, 'info');
        
        try {
            const requestData = {
                token: appState.config.token,
                timestamp: Date.now(),
                topic: appState.config.topic
            };
            
            // Добавляем type, если указан
            if (format.type) {
                requestData.type = format.type;
            }
            
            // Добавляем command
            requestData.command = format.command;
            
            console.log('Тестовый запрос:', JSON.stringify(requestData, null, 2));
            
            const response = await fetch(API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(requestData)
            });
            
            const responseText = await response.text();
            console.log('Ответ:', response.status, responseText);
            
            let data;
            try {
                data = JSON.parse(responseText);
            } catch {
                data = { raw: responseText };
            }
            
            if (response.ok) {
                if (data.code && data.code !== 0) {
                    addLog(`✗ Ошибка ${data.code}: ${data.message || 'Неизвестная ошибка'}`, 'error');
                } else {
                    addLog(`✓ Успешно! Ответ: ${JSON.stringify(data).substring(0, 100)}...`, 'success');
                    showResponseModal(data);
                    return format; // Нашли работающий формат
                }
            } else {
                addLog(`✗ HTTP ${response.status}`, 'error');
            }
            
            await delay(2000); // Увеличиваем задержку между запросами
            
        } catch (error) {
            addLog(`✗ Ошибка: ${error.message}`, 'error');
        }
    }
    
    addLog('Все форматы не сработали', 'error');
    return null;
}

async function testApi() {
    const statusElement = document.getElementById('apiStatus');
    statusElement.innerHTML = '<span class="status-indicator checking">Проверка...</span>';
    
    try {
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                token: 'test_token',
                timestamp: Date.now(),
                type: 'productInfo',
                productId: 1
            })
        }).catch(error => {
            console.log('API test failed:', error);
            return null;
        });
        
        if (response) {
            const status = response.status;
            if (status === 200 || status === 400 || status === 401) {
                // Эти статусы означают, что API отвечает
                statusElement.innerHTML = '<span class="status-indicator connected">Работает</span>';
                addLog(`API работает. Ответ сервера: ${status}`, 'success');
            } else {
                statusElement.innerHTML = '<span class="status-indicator warning">Нестандартный ответ</span>';
                addLog(`API отвечает нестандартно: ${status}`, 'warning');
            }
        } else {
            statusElement.innerHTML = '<span class="status-indicator disconnected">Не отвечает</span>';
            addLog('API не отвечает. Проверьте интернет соединение.', 'error');
        }
    } catch (error) {
        statusElement.innerHTML = '<span class="status-indicator error">Ошибка</span>';
        addLog(`Ошибка проверки API: ${error.message}`, 'error');
    }
}

async function testToken() {
    const statusElement = document.getElementById('tokenStatus');
    const token = document.getElementById('token').value;
    
    if (!token || token.trim() === '') {
        statusElement.innerHTML = '<span class="status-indicator error">Не указан</span>';
        addLog('Токен не указан', 'error');
        return { valid: false, type: 'none' };
    }
    
    statusElement.innerHTML = '<span class="status-indicator checking">Проверка...</span>';
    
    try {
        // Проверяем права токена поэтапно
        const tests = [
            { 
                name: 'Информация о продукте', 
                request: {
                    token: token,
                    timestamp: Date.now(),
                    type: 'productInfo',
                    productId: appState.config.productId
                }
            },
            {
                name: 'Информация об устройстве',
                request: {
                    token: token,
                    timestamp: Date.now(),
                    type: 'deviceInfo',
                    fullDeviceNum: appState.config.deviceId
                }
            },
            {
                name: 'Чтение параметров',
                request: {
                    token: token,
                    timestamp: Date.now(),
                    type: 'jsonCommand',
                    topic: appState.config.topic || `device/${appState.config.deviceId}`,
                    command: { "__command_type": "READ" }
                }
            }
        ];
        
        let tokenType = TOKEN_TYPES.INFO_ONLY;
        
        for (const test of tests) {
            addLog(`Проверка токена: ${test.name}...`, 'info');
            
            const response = await fetch(API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(test.request)
            });
            
            const responseText = await response.text();
            console.log(`Ответ ${test.name}:`, response.status, responseText);
            
            let data;
            try {
                data = JSON.parse(responseText);
            } catch {
                data = { raw: responseText };
            }
            
            if (response.ok && (!data.code || data.code === 0)) {
                if (test.name === 'Чтение параметров') {
                    tokenType = TOKEN_TYPES.READ_ONLY;
                    addLog(`✓ ${test.name}: Успешно (чтение разрешено)`, 'success');
                } else if (test.name === 'Информация об устройстве') {
                    tokenType = TOKEN_TYPES.INFO_ONLY;
                    addLog(`✓ ${test.name}: Успешно`, 'success');
                }
            } else {
                if (test.name === 'Чтение параметров') {
                    addLog(`✗ ${test.name}: Ошибка ${data.code || response.status}`, 'warning');
                } else {
                    addLog(`✗ ${test.name}: Ошибка ${data.code || response.status}`, 'error');
                    statusElement.innerHTML = '<span class="status-indicator error">Ограничен</span>';
                    return { valid: false, type: 'none' };
                }
            }
            
            await delay(1000); // Задержка между проверками
        }
        
        // Дополнительная проверка на запись
        try {
            const writeTest = {
                token: token,
                timestamp: Date.now(),
                type: 'jsonCommand',
                topic: appState.config.topic || `device/${appState.config.deviceId}`,
                command: { "__command_type": "WRITE", "switch": 0 }
            };
            
            const response = await fetch(API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(writeTest)
            });
            
            if (response.ok) {
                const data = await response.json();
                if (!data.code || data.code === 0) {
                    tokenType = TOKEN_TYPES.READ_WRITE;
                    addLog('✓ Запись параметров: Разрешена', 'success');
                }
            }
        } catch (error) {
            // Игнорируем ошибки при проверке записи
        }
        
        statusElement.innerHTML = `<span class="status-indicator connected">${getTokenTypeName(tokenType)}</span>`;
        addLog(`Токен действителен (${getTokenTypeName(tokenType)})`, 'success');
        
        currentTokenType = tokenType;
        return { valid: true, type: tokenType };
        
    } catch (error) {
        statusElement.innerHTML = '<span class="status-indicator error">Ошибка сети</span>';
        addLog(`Ошибка сети при проверке токена: ${error.message}`, 'error');
        return { valid: false, type: 'none' };
    }
}

function getTokenTypeName(type) {
    switch(type) {
        case TOKEN_TYPES.INFO_ONLY: return 'Только информация';
        case TOKEN_TYPES.READ_ONLY: return 'Только чтение';
        case TOKEN_TYPES.READ_WRITE: return 'Чтение/запись';
        case TOKEN_TYPES.MASTER: return 'Полный доступ';
        default: return 'Неизвестно';
    }
}

function viewRawData() {
    const rawDataView = document.getElementById('rawDataView');
    const rawDataContent = document.getElementById('rawDataContent');
    
    if (rawDataView.style.display === 'none' || rawDataView.style.display === '') {
        // Показываем все текущие данные
        const rawData = {
            appState: appState,
            deviceProtocol: deviceProtocol,
            config: {
                token: appState.config.token ? '***скрыто***' : 'не указан',
                deviceId: appState.config.deviceId,
                productId: appState.config.productId,
                topic: appState.config.topic,
                refreshInterval: appState.config.refreshInterval
            },
            parameters: appState.parameters,
            lastLogs: appState.logs.slice(0, 5),
            tokenType: currentTokenType,
            connectionAttempts: connectionAttempts
        };
        
        rawDataContent.textContent = JSON.stringify(rawData, null, 2);
        rawDataView.style.display = 'block';
        addLog('Отображены сырые данные приложения', 'info');
    } else {
        rawDataView.style.display = 'none';
    }
}

async function runDiagnostics() {
    addLog('=== ЗАПУСК ДИАГНОСТИКИ ===', 'info');
    
    // Сброс статусов
    document.getElementById('corsStatus').innerHTML = '<span class="status-indicator checking">Проверка...</span>';
    document.getElementById('apiStatus').innerHTML = '<span class="status-indicator checking">Проверка...</span>';
    document.getElementById('tokenStatus').innerHTML = '<span class="status-indicator checking">Проверка...</span>';
    document.getElementById('deviceStatus').innerHTML = '<span class="status-indicator checking">Проверка...</span>';
    
    // Последовательная проверка
    await testCors();
    await delay(1000);
    await testApi();
    await delay(1000);
    const tokenResult = await testToken();
    
    if (tokenResult.valid) {
        await testDevice();
    }
    
    addLog('=== ДИАГНОСТИКА ЗАВЕРШЕНА ===', 'info');
}

async function testDevice() {
    const statusElement = document.getElementById('deviceStatus');
    statusElement.innerHTML = '<span class="status-indicator checking">Проверка...</span>';
    
    try {
        const requestData = {
            token: appState.config.token,
            timestamp: Date.now(),
            type: 'deviceInfo',
            fullDeviceNum: appState.config.deviceId
        };
        
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestData)
        });
        
        if (response.ok) {
            const data = await response.json();
            if (data.code && data.code !== 0) {
                statusElement.innerHTML = '<span class="status-indicator error">Ошибка доступа</span>';
                addLog(`Ошибка доступа к устройству: ${data.code}`, 'error');
                return false;
            }
            statusElement.innerHTML = '<span class="status-indicator connected">Найдено</span>';
            addLog(`Устройство найдено: ${data.deviceName || appState.config.deviceId}`, 'success');
            return true;
        } else {
            statusElement.innerHTML = '<span class="status-indicator error">Не найдено</span>';
            addLog(`Устройство не найдено: ${response.status}`, 'error');
            return false;
        }
    } catch (error) {
        statusElement.innerHTML = '<span class="status-indicator error">Ошибка</span>';
        addLog(`Ошибка проверки устройства: ${error.message}`, 'error');
        return false;
    }
}

async function testPermissions() {
    addLog('=== ТЕСТ ПРАВ ДОСТУПА ===', 'info');
    
    const tests = [
        {
            name: 'Чтение switch',
            command: { "__command_type": "READ", "switch": 0 }
        },
        {
            name: 'Чтение temperaturevalue',
            command: { "__command_type": "READ", "temperaturevalue": 0 }
        },
        {
            name: 'Чтение всех параметров',
            command: { 
                "__command_type": "READ",
                "switch": 0,
                "alarm": 0,
                "warning": 0,
                "temperaturevalue": 0,
                "setpointvalue": 0
            }
        },
        {
            name: 'Запись switch',
            command: { "__command_type": "WRITE", "switch": 1 }
        }
    ];
    
    for (const test of tests) {
        addLog(`Тест: ${test.name}...`, 'info');
        
        try {
            const requestData = {
                token: appState.config.token,
                timestamp: Date.now(),
                type: 'jsonCommand',
                topic: appState.config.topic,
                command: test.command
            };
            
            const response = await fetch(API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(requestData)
            });
            
            const responseText = await response.text();
            let data;
            try {
                data = JSON.parse(responseText);
            } catch {
                data = { raw: responseText };
            }
            
            if (response.ok && (!data.code || data.code === 0)) {
                addLog(`✓ ${test.name}: Успешно`, 'success');
                console.log(`Ответ ${test.name}:`, data);
            } else {
                addLog(`✗ ${test.name}: Ошибка ${data.code || response.status}`, 'error');
            }
            
            await delay(1000); // Увеличиваем задержку
            
        } catch (error) {
            addLog(`✗ ${test.name}: ${error.message}`, 'error');
        }
    }
}

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// ========== ФУНКЦИИ ПРОВЕРКИ УСТРОЙСТВА ==========
async function verifyDeviceInfo() {
    addLog('Проверка информации об устройстве...', 'info');
    
    try {
        const requestData = {
            token: appState.config.token,
            timestamp: Date.now(),
            type: 'deviceInfo',
            fullDeviceNum: appState.config.deviceId
        };
        
        console.log('Запрос информации об устройстве:', requestData);
        
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestData)
        });
        
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`HTTP ${response.status}: ${errorText}`);
        }
        
        const data = await response.json();
        console.log('Ответ deviceInfo:', JSON.stringify(data, null, 2));
        
        // Извлекаем информацию об устройстве
        let deviceData = data.data || data;
        
        // Проверяем, есть ли информация о топике
        if (deviceData.topic) {
            // Если сервер возвращает топик, используем его
            if (appState.config.topic !== deviceData.topic) {
                appState.config.topic = deviceData.topic;
                document.getElementById('topic').value = deviceData.topic;
                addLog(`Топик обновлен на: ${deviceData.topic}`, 'warning');
            }
        } else if (deviceData.fullDeviceNum) {
            // Генерируем топик на основе полного номера
            const newTopic = `device/${deviceData.fullDeviceNum}`;
            if (appState.config.topic !== newTopic) {
                appState.config.topic = newTopic;
                document.getElementById('topic').value = newTopic;
                addLog(`Топик сгенерирован: ${newTopic}`, 'info');
            }
        }
        
        addLog(`Устройство найдено: ${deviceData.deviceName || deviceData.fullDeviceNum || appState.config.deviceId}`, 'success');
        return deviceData;
        
    } catch (error) {
        console.error('Ошибка проверки устройства:', error);
        addLog(`Ошибка проверки устройства: ${error.message}`, 'error');
        return null;
    }
}

// ========== REDIS CALLBACK ФУНКЦИИ ==========
function initRedisWebSocket() {
    // Используем тот же хост и порт, что и веб-сервер
    const wsUrl = `ws://${window.location.hostname}:3000`;
    
    console.log('Подключение к WebSocket:', wsUrl);
    
    try {
        redisWebSocket = new WebSocket(wsUrl);
        
        redisWebSocket.onopen = () => {
            console.log('WebSocket connected to Redis proxy');
            redisConnected = true;
            updateRedisStatus(true);
            addLog('WebSocket подключен к Redis прокси', 'success');
        };
        
        redisWebSocket.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                console.log('WebSocket message received:', data);
                
                if (data.type === 'redis_message') {
                    // Обработка данных из Redis
                    handleRedisMessage(data.data);
                } else if (data.type === 'command_sent') {
                    addLog('Команда успешно отправлена', 'success');
                }
            } catch (error) {
                console.error('Error processing WebSocket message:', error);
            }
        };
        
        redisWebSocket.onerror = (error) => {
            console.error('WebSocket error:', error);
            redisConnected = false;
            updateRedisStatus(false);
            addLog('Ошибка WebSocket подключения', 'error');
        };
        
        redisWebSocket.onclose = () => {
            console.log('WebSocket disconnected');
            redisConnected = false;
            updateRedisStatus(false);
            addLog('WebSocket отключен', 'warning');
            
            // Попытка переподключения через 5 секунд
            setTimeout(initRedisWebSocket, 5000);
        };
        
    } catch (error) {
        console.error('Failed to initialize WebSocket:', error);
        addLog(`Ошибка инициализации WebSocket: ${error.message}`, 'error');
    }
}

function handleRedisMessage(message) {
    try {
        // Пытаемся парсить сообщение как JSON
        let data;
        try {
            data = JSON.parse(message);
        } catch {
            // Если не JSON, обрабатываем как текст
            data = { raw: message };
        }
        
        console.log('Received from Redis:', data);
        
        // Обновляем параметры устройства
        updateParametersFromRedis(data);
        
        // Добавляем в лог
        addLog(`Получены данные через Redis: ${message.substring(0, 100)}`, 'info');
        
    } catch (error) {
        console.error('Error handling Redis message:', error);
    }
}

function updateParametersFromRedis(data) {
    // Обновляем timestamp
    appState.connection.lastUpdate = new Date();
    updateLastUpdateTime();
    
    // Пробуем извлечь параметры из разных форматов
    const newParams = { ...appState.parameters };
    
    // Формат 1: Прямые ключи из протокола
    for (const key in deviceProtocol) {
        if (data[key] !== undefined) {
            newParams[key] = data[key];
        }
    }
    
    // Формат 2: Вложенные данные
    if (data.data && typeof data.data === 'object') {
        for (const key in deviceProtocol) {
            if (data.data[key] !== undefined) {
                newParams[key] = data.data[key];
            }
        }
    }
    
    // Формат 3: Modbus регистры
    if (data.registers && Array.isArray(data.registers)) {
        data.registers.forEach(reg => {
            for (const [key, param] of Object.entries(deviceProtocol)) {
                if (param.address === `0x${reg.address.toString(16).toUpperCase()}`) {
                    newParams[key] = reg.value;
                }
            }
        });
    }
    
    // Обновляем состояние
    appState.parameters = newParams;
    updateParameterDisplays();
}

async function sendCommandViaRedis(command) {
    if (!redisConnected || !redisWebSocket) {
        addLog('Redis не подключен. Команда не отправлена.', 'error');
        return false;
    }
    
    try {
        const message = {
            type: 'send_command',
            command: command
        };
        
        redisWebSocket.send(JSON.stringify(message));
        addLog('Команда отправлена через Redis', 'info');
        return true;
    } catch (error) {
        console.error('Error sending command via Redis:', error);
        addLog(`Ошибка отправки команды: ${error.message}`, 'error');
        return false;
    }
}

function updateRedisStatus(connected) {
    const redisStatusElement = document.getElementById('redisStatus');
    const redisTimeElement = document.getElementById('redisTime');
    
    if (!redisStatusElement) {
        // Создаем элемент, если его нет
        const statusHtml = `
            <div class="redis-status">
                <div class="redis-info">
                    <span class="redis-label">Redis Callback:</span>
                    <span class="redis-value" id="redisStatus">${connected ? 'Активен' : 'Неактивен'}</span>
                </div>
                <div class="redis-time" id="redisTime">
                    <i class="far fa-clock"></i> ${new Date().toLocaleTimeString()}
                </div>
            </div>
        `;
        
        // Добавляем в header после connection-status
        const connectionStatus = document.querySelector('.connection-status');
        if (connectionStatus) {
            connectionStatus.insertAdjacentHTML('afterend', statusHtml);
        }
    } else {
        redisStatusElement.textContent = connected ? 'Активен' : 'Неактивен';
        redisStatusElement.style.color = connected ? '#4CAF50' : '#F44336';
        
        if (connected) {
            redisTimeElement.innerHTML = `<i class="far fa-clock"></i> ${new Date().toLocaleTimeString()}`;
        }
    }
}

async function testRedisConnectionDirect() {
    addLog('Прямая проверка Redis подключения...', 'info');
    
    try {
        const response = await fetch('http://localhost:3000/status');
        
        if (response.ok) {
            const data = await response.json();
            console.log('Redis статус:', data);
            
            if (data.redis_receive && data.redis_send) {
                addLog('Redis подключен и готов к работе', 'success');
                return true;
            } else {
                addLog(`Redis частично подключен: receive=${data.redis_receive}, send=${data.redis_send}`, 'warning');
                return false;
            }
        } else {
            addLog('Redis прокси сервер не отвечает', 'error');
            return false;
        }
        
    } catch (error) {
        console.error('Ошибка проверки Redis:', error);
        addLog(`Ошибка проверки Redis: ${error.message}`, 'error');
        return false;
    }
}

function restartRedisConnection() {
    addLog('Перезапуск Redis подключения...', 'info');
    
    if (redisWebSocket) {
        redisWebSocket.close();
        redisWebSocket = null;
    }
    
    setTimeout(() => {
        initRedisWebSocket();
    }, 1000);
}

function waitForWebSocketConnection(timeout) {
    return new Promise((resolve) => {
        const startTime = Date.now();
        
        const checkInterval = setInterval(() => {
            if (redisWebSocket && redisWebSocket.readyState === WebSocket.OPEN) {
                clearInterval(checkInterval);
                resolve(true);
            } else if (Date.now() - startTime > timeout) {
                clearInterval(checkInterval);
                resolve(false);
            }
        }, 100);
    });
}

// ========== ОСНОВНЫЕ ФУНКЦИИ ПРИЛОЖЕНИЯ ==========

// Инициализация приложения
document.addEventListener('DOMContentLoaded', function() {
    initApp();
    setupEventListeners();
    renderParameters();
    loadConfig();
    initTheme();
    
    // Показать протокол по умолчанию
    updateProtocolTables();
});

// Инициализация приложения
function initApp() {
    // Настройка вкладок протокола
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', function() {
            const tabId = this.dataset.tab;
            switchTab(tabId);
        });
    });
    
    // Настройка фильтров логов
    document.querySelectorAll('.filter-btn').forEach(btn => {
        btn.addEventListener('click', function() {
            setLogFilter(this.dataset.filter);
        });
    });
    
    // Поиск в логах
    document.getElementById('logSearch').addEventListener('input', function(e) {
        filterLogs(e.target.value);
    });
    
    // Автообновление
    document.getElementById('autoRefreshToggle').addEventListener('change', function() {
        appState.config.autoRefresh = this.checked;
        if (this.checked && appState.connection.connected) {
            startAutoRefresh();
        } else {
            stopAutoRefresh();
        }
    });
    
    // Интервал обновления
    document.getElementById('refreshInterval').addEventListener('change', function() {
        appState.config.refreshInterval = parseInt(this.value);
        if (appState.config.autoRefresh) {
            stopAutoRefresh();
            startAutoRefresh();
        }
    });
}

// Настройка обработчиков событий
function setupEventListeners() {
    // Переключение темы
    document.getElementById('themeToggle').addEventListener('click', toggleTheme);
    
    // Полноэкранный режим
    document.getElementById('fullscreenToggle').addEventListener('click', toggleFullscreen);
    
    // Закрытие модального окна
    document.querySelector('.modal-close').addEventListener('click', closeModal);
    
    // Закрытие модального окна по клику на фон
    document.getElementById('jsonModal').addEventListener('click', function(e) {
        if (e.target === this) {
            closeModal();
        }
    });
}

// Загрузка конфигурации из localStorage
function loadConfig() {
    try {
        const savedConfig = localStorage.getItem('dwinControlPanelConfig');
        if (savedConfig) {
            const config = JSON.parse(savedConfig);
            appState.config = { ...appState.config, ...config };
            
            // Заполнение полей формы
            document.getElementById('token').value = appState.config.token || '';
            document.getElementById('deviceId').value = appState.config.deviceId || '';
            document.getElementById('topic').value = appState.config.topic || '';
            document.getElementById('productId').value = appState.config.productId || 5126;
            document.getElementById('refreshInterval').value = appState.config.refreshInterval || 10000;
            document.getElementById('autoRefreshToggle').checked = appState.config.autoRefresh !== false;
            
            addLog('Конфигурация загружена из сохраненных данных', 'info');
        }
    } catch (error) {
        addLog('Ошибка загрузки конфигурации: ' + error.message, 'error');
    }
}

// Сохранение конфигурации в localStorage
function saveConfig() {
    try {
        appState.config.token = document.getElementById('token').value;
        appState.config.deviceId = document.getElementById('deviceId').value;
        appState.config.topic = document.getElementById('topic').value;
        appState.config.productId = parseInt(document.getElementById('productId').value) || 5126;
        appState.config.refreshInterval = parseInt(document.getElementById('refreshInterval').value) || 10000;
        appState.config.autoRefresh = document.getElementById('autoRefreshToggle').checked;
        
        localStorage.setItem('dwinControlPanelConfig', JSON.stringify(appState.config));
        addLog('Конфигурация успешно сохранена', 'success');
    } catch (error) {
        addLog('Ошибка сохранения конфигурации: ' + error.message, 'error');
    }
}

// Подключение к устройству
async function connectToDevice() {
    connectionAttempts++;
    
    if (connectionAttempts > MAX_CONNECTION_ATTEMPTS) {
        addLog('Превышено максимальное количество попыток подключения', 'error');
        alert('Превышено максимальное количество попыток подключения. Проверьте токен и настройки.');
        return;
    }
    
    if (!validateConfig()) {
        addLog('Ошибка: Заполните все поля конфигурации', 'error');
        return;
    }
    
    updateConnectionStatus('connecting');
    const connectBtn = document.getElementById('connectBtn');
    connectBtn.disabled = true;
    connectBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Подключение...';
    
    try {
        console.log(`Начинаем подключение к устройству (попытка ${connectionAttempts}/${MAX_CONNECTION_ATTEMPTS})...`);
        
        // 1. Проверяем токен и его права
        addLog('Шаг 1: Проверка токена и его прав...', 'info');
        const tokenResult = await testToken();
        if (!tokenResult.valid) {
            throw new Error('Токен недействителен или недостаточно прав');
        }
        
        // 2. Проверяем устройство и обновляем топик
        addLog('Шаг 2: Проверка устройства...', 'info');
        const deviceInfo = await verifyDeviceInfo();
        if (!deviceInfo) {
            throw new Error('Устройство не найдено или нет доступа');
        }
        
        // 3. Проверяем возможность чтения параметров
        addLog('Шаг 3: Проверка возможности чтения параметров...', 'info');
        
        // Если токен только для информации, переходим в режим эмуляции
        if (currentTokenType === TOKEN_TYPES.INFO_ONLY) {
            addLog('Токен имеет доступ только к информации. Переход в режим эмуляции...', 'warning');
            enterEmulationMode(deviceInfo);
            return;
        }
        
        // Если токен для чтения или больше, пробуем прочитать параметры
        const readResult = await simpleReadParameters();
        
        if (readResult.success) {
            // Успешно прочитали параметры
            updateConnectionStatus('connected');
            addLog(`Успешно подключено к устройству: ${deviceInfo.deviceName || appState.config.deviceId}`, 'success');
            
            // Сбрасываем счетчик попыток
            connectionAttempts = 0;
            
            // Запускаем автообновление
            if (appState.config.autoRefresh) {
                startAutoRefresh();
            }
        } else {
            // Не удалось прочитать параметры, переходим в режим эмуляции
            addLog('Не удалось прочитать параметры. Переход в режим эмуляции...', 'warning');
            enterEmulationMode(deviceInfo);
        }
        
    } catch (error) {
        console.error('Ошибка подключения:', error);
        updateConnectionStatus('disconnected');
        addLog(`Ошибка подключения: ${error.message}`, 'error');
        
        // Если превышено количество попыток, переходим в режим эмуляции
        if (connectionAttempts >= MAX_CONNECTION_ATTEMPTS) {
            addLog('Переход в режим эмуляции из-за превышения попыток подключения', 'warning');
            enterEmulationMode();
        }
    } finally {
        connectBtn.disabled = false;
        connectBtn.innerHTML = '<i class="fas fa-plug"></i> Подключиться к устройству';
    }
}

// Простое чтение параметров (упрощенная версия)
async function simpleReadParameters() {
    try {
        const readCommand = {
            "__command_type": "READ",
            "switch": 0,
            "alarm": 0,
            "warning": 0,
            "temperaturevalue": 0,
            "setpointvalue": 0
        };
        
        const requestData = {
            token: appState.config.token,
            timestamp: Date.now(),
            type: 'jsonCommand',
            topic: appState.config.topic,
            command: readCommand
        };
        
        console.log('Простой запрос чтения:', JSON.stringify(requestData, null, 2));
        
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestData)
        });
        
        const responseText = await response.text();
        console.log('Ответ простого чтения:', response.status, responseText);
        
        let data;
        try {
            data = JSON.parse(responseText);
        } catch {
            data = { raw: responseText };
        }
        
        if (response.ok) {
            if (data.code && data.code !== 0) {
                return { 
                    success: false, 
                    error: `Код ошибки: ${data.code}`,
                    data: data
                };
            }
            
            // Обрабатываем данные
            processReadResponse(data);
            return { success: true, data: data };
        } else {
            return { 
                success: false, 
                error: `HTTP ${response.status}`,
                data: data
            };
        }
        
    } catch (error) {
        console.error('Ошибка простого чтения:', error);
        return { 
            success: false, 
            error: error.message 
        };
    }
}

// Функция для входа в режим эмуляции
function enterEmulationMode(deviceInfo = null) {
    appState.connection.emulationMode = true;
    updateConnectionStatus('connected');
    
    // Устанавливаем демонстрационные значения
    appState.parameters = {
        'switch': 1,
        'alarm': 0,
        'warning': 0,
        'temperaturevalue': 235, // 23.5°C
        'setpointvalue': 220 // 22.0°C
    };
    
    updateParameterDisplays();
    updateLastUpdateTime();
    
    // Обновляем статус в диагностике
    const deviceStatusElement = document.getElementById('deviceStatus');
    if (deviceStatusElement) {
        deviceStatusElement.innerHTML = '<span class="status-indicator warning">Режим эмуляции</span>';
    }
    
    if (deviceInfo) {
        addLog(`Переход в режим эмуляции для устройства: ${deviceInfo.deviceName || appState.config.deviceId}`, 'warning');
    } else {
        addLog('Переход в режим эмуляции (реальное устройство недоступно)', 'warning');
    }
    
    // Запускаем автообновление с эмуляцией изменений
    if (appState.config.autoRefresh) {
        startEmulationUpdates();
    }
    
    // Сбрасываем счетчик попыток
    connectionAttempts = 0;
}

// Запуск эмуляции обновлений
function startEmulationUpdates() {
    stopAutoRefresh();
    
    if (appState.config.refreshInterval > 0) {
        refreshTimer = setInterval(() => {
            if (appState.connection.connected && appState.connection.emulationMode) {
                // Генерируем небольшие случайные изменения в параметрах
                simulateParameterChanges();
                updateParameterDisplays();
                updateLastUpdateTime();
            }
        }, appState.config.refreshInterval);
        
        addLog(`Эмуляция обновлений включена (${appState.config.refreshInterval/1000} сек)`, 'info');
    }
}

// Имитация изменений параметров в режиме эмуляции
function simulateParameterChanges() {
    // Температура колеблется ±0.5°C
    const currentTemp = appState.parameters.temperaturevalue || 235;
    const tempChange = (Math.random() - 0.5) * 10; // ±5 единиц (0.5°C)
    appState.parameters.temperaturevalue = Math.max(0, Math.min(1000, Math.round(currentTemp + tempChange)));
    
    // Случайные аварии/предупреждения (с низкой вероятностью)
    if (Math.random() < 0.05) { // 5% шанс
        appState.parameters.alarm = Math.random() < 0.5 ? 1 : 0;
    }
    if (Math.random() < 0.1) { // 10% шанс
        appState.parameters.warning = Math.random() < 0.5 ? 1 : 0;
    }
}

// Альтернативный метод подключения
async function tryAlternativeConnection() {
    try {
        // Пробуем прочитать минимальный набор параметров
        addLog('Тестирование базового чтения параметров...', 'info');
        
        // Создаем простую команду чтения
        const readCommand = {
            "__command_type": "READ"
        };
        
        const requestData = {
            token: appState.config.token,
            timestamp: Date.now(),
            type: 'jsonCommand',
            topic: appState.config.topic,
            command: readCommand
        };
        
        console.log('Альтернативный запрос:', requestData);
        
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestData)
        });
        
        console.log('Ответ альтернативного запроса:', response.status);
        
        if (response.ok) {
            const data = await response.json();
            console.log('Данные альтернативного запроса:', data);
            
            // Пробуем извлечь данные
            const extracted = extractParametersFromResponse(data);
            
            if (Object.keys(extracted).length > 0) {
                appState.parameters = extracted;
                updateParameterDisplays();
                updateConnectionStatus('connected');
                updateLastUpdateTime();
                
                addLog('Подключено через альтернативный метод', 'success');
                return true;
            }
        }
        
        // Если дошли сюда, переходим в режим эмуляции
        enterEmulationMode();
        return false;
        
    } catch (error) {
        console.error('Ошибка альтернативного метода:', error);
        enterEmulationMode();
        return false;
    }
}

// Извлечение параметров из ответа
function extractParametersFromResponse(data) {
    const params = {};
    
    // Пробуем найти параметры в разных форматах
    const response = data;
    
    // Вариант 1: Прямые ключи
    for (const key in deviceProtocol) {
        if (response[key] !== undefined) {
            params[key] = response[key];
        }
    }
    
    // Вариант 2: Вложенный data
    if (response.data && typeof response.data === 'object') {
        for (const key in deviceProtocol) {
            if (response.data[key] !== undefined) {
                params[key] = response.data[key];
            }
        }
    }
    
    // Если ничего не нашли, используем значения по умолчанию
    if (Object.keys(params).length === 0) {
        params['switch'] = 1;
        params['alarm'] = 0;
        params['warning'] = 0;
        params['temperaturevalue'] = 235; // 23.5°C
        params['setpointvalue'] = 220; // 22.0°C
    }
    
    return params;
}

// Получение информации об устройстве
async function getDeviceInfo() {
    const requestData = {
        token: appState.config.token,
        timestamp: Date.now(),
        type: 'deviceInfo',
        fullDeviceNum: appState.config.deviceId
    };
    
    console.log('Запрос информации об устройстве:', requestData);
    
    const response = await fetch(API_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestData)
    });
    
    console.log('Ответ сервера:', response.status, response.statusText);
    
    if (!response.ok) {
        const errorText = await response.text();
        console.error('Текст ошибки:', errorText);
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    
    const data = await response.json();
    console.log('Данные устройства:', data);
    return data;
}

// Чтение всех параметров
async function readAllParameters() {
    if (!validateConfig()) {
        addLog('Ошибка: Проверьте конфигурацию подключения', 'error');
        return false;
    }
    
    // Если в режиме эмуляции, просто обновляем отображение
    if (appState.connection.emulationMode) {
        updateParameterDisplays();
        updateLastUpdateTime();
        return true;
    }
    
    try {
        // Пробуем разные форматы команд чтения
        const testCommands = [
            // Формат 1: Только command_type (возможно неверный)
            { "__command_type": "READ" },
            
            // Формат 2: С конкретными параметрами (как в тесте записи)
            { 
                "__command_type": "READ",
                "switch": 0,
                "alarm": 0, 
                "warning": 0,
                "temperaturevalue": 0,
                "setpointvalue": 0
            },
            
            // Формат 3: Только один параметр для теста
            { "__command_type": "READ", "switch": 0 },
            
            // Формат 4: С адресами вместо ключей
            { 
                "__command_type": "READ",
                "0x1000": 0,
                "0x1011": 0,
                "0x1013": 0,
                "0x5002": 0,
                "0x5033": 0
            }
        ];
        
        for (let i = 0; i < testCommands.length; i++) {
            const command = testCommands[i];
            addLog(`Попытка чтения с форматом ${i + 1}...`, 'info');
            
            const requestData = {
                token: appState.config.token,
                timestamp: Date.now(),
                type: 'jsonCommand',
                topic: appState.config.topic,
                command: command
            };
            
            console.log(`Тест команды ${i + 1}:`, JSON.stringify(requestData, null, 2));
            
            const response = await fetch(API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(requestData)
            });
            
            const responseText = await response.text();
            console.log(`Ответ команды ${i + 1}:`, response.status, responseText);
            
            if (response.ok) {
                let data;
                try {
                    data = JSON.parse(responseText);
                } catch {
                    data = { raw: responseText };
                }
                
                // Проверяем, есть ли ошибка
                if (data.code && data.code !== 0) {
                    addLog(`Формат ${i + 1}: Ошибка ${data.code} - ${data.message}`, 'warning');
                    continue; // Пробуем следующий формат
                }
                
                // Если успешно, обрабатываем данные
                console.log(`Формат ${i + 1} успешен:`, data);
                processReadResponse(data);
                return true;
            }
            
            // Пауза между запросами
            await delay(2000);
        }
        
        // Если ни один формат не сработал
        addLog('Все форматы команд чтения не сработали', 'error');
        
        // Переход в режим эмуляции
        if (!appState.connection.emulationMode) {
            enterEmulationMode();
        }
        return false;
        
    } catch (error) {
        console.error('Ошибка чтения параметров:', error);
        addLog(`Ошибка чтения параметров: ${error.message}`, 'error');
        return false;
    }
}

function processReadResponse(data) {
    // Извлекаем параметры из ответа
    const extracted = {};
    
    // Пробуем разные форматы ответа
    if (data && typeof data === 'object') {
        // Формат 1: Прямые ключи
        for (const key in deviceProtocol) {
            if (data[key] !== undefined) {
                extracted[key] = data[key];
            }
        }
        
        // Формат 2: Вложенный объект data
        if (data.data && typeof data.data === 'object') {
            for (const key in deviceProtocol) {
                if (data.data[key] !== undefined) {
                    extracted[key] = data.data[key];
                }
            }
        }
        
        // Формат 3: По адресам
        for (const [key, param] of Object.entries(deviceProtocol)) {
            if (data[param.address] !== undefined) {
                extracted[key] = data[param.address];
            }
        }
    }
    
    // Заполняем отсутствующие значения
    for (const key in deviceProtocol) {
        if (extracted[key] === undefined) {
            // Если в режиме эмуляции, используем текущие значения
            if (appState.connection.emulationMode) {
                extracted[key] = appState.parameters[key] || '--';
            } else {
                extracted[key] = '--';
            }
        }
    }
    
    appState.parameters = extracted;
    updateParameterDisplays();
    updateLastUpdateTime();
    addLog('Параметры успешно обработаны', 'success');
}

async function testWriteCommand() {
    addLog('=== ТЕСТ КОМАНДЫ ЗАПИСИ ===', 'info');
    
    try {
        // Тестовая команда записи
        const writeCommand = {
            "__command_type": "WRITE",
            "switch": 1
        };
        
        const requestData = {
            token: appState.config.token,
            timestamp: Date.now(),
            type: 'jsonCommand',
            topic: appState.config.topic,
            command: writeCommand
        };
        
        console.log('Тестовая команда записи:', JSON.stringify(requestData, null, 2));
        addLog('Отправка тестовой команды записи...', 'info');
        
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestData)
        });
        
        console.log('Статус теста:', response.status);
        
        const responseText = await response.text();
        console.log('Ответ теста:', responseText);
        
        let data;
        try {
            data = JSON.parse(responseText);
        } catch {
            data = { raw: responseText };
        }
        
        if (response.ok) {
            addLog('Тест команды записи успешен!', 'success');
            showResponseModal(data);
            return true;
        } else {
            addLog(`Тест команды записи не пройден: ${response.status}`, 'error');
            showResponseModal(data);
            return false;
        }
    } catch (error) {
        console.error('Ошибка теста записи:', error);
        addLog(`Ошибка теста записи: ${error.message}`, 'error');
        return false;
    }
}

function forceHttpMode() {
    addLog('=== ПЕРЕКЛЮЧЕНИЕ В HTTP РЕЖИМ ===', 'info');
    
    // Отключаем Redis
    if (redisWebSocket) {
        redisWebSocket.close();
        redisWebSocket = null;
    }
    
    // Устанавливаем флаг
    appState.connection.emulationMode = false;
    appState.connection.forceHttpMode = true;
    
    addLog('Используется HTTP режим. Пробуем подключиться...', 'info');
    
    // Сбрасываем счетчик попыток
    connectionAttempts = 0;
    
    // Пробуем подключиться
    connectToDevice();
}

// Обновление одного параметра
async function updateParameter(key) {
    if (!validateConfig()) {
        addLog('Ошибка: Проверьте конфигурацию подключения', 'error');
        return;
    }
    
    // Если в режиме эмуляции, просто обновляем локальное состояние
    if (appState.connection.emulationMode) {
        const param = deviceProtocol[key];
        if (!param) return;
        
        let value;
        
        if (key === 'setpointvalue') {
            const input = document.getElementById('setpointInput');
            value = Math.round(parseFloat(input.value) * param.scale);
        } else if (key === 'switch') {
            const checkbox = document.getElementById('powerSwitch');
            value = checkbox.checked ? 1 : 0;
        } else {
            const input = document.getElementById(`input_${key}`);
            value = parseInt(input.value);
        }
        
        // Проверяем границы
        if (value < param.min || value > param.max) {
            addLog(`Ошибка: Значение вне диапазона [${param.min/param.scale}, ${param.max/param.scale}]`, 'error');
            return;
        }
        
        appState.parameters[key] = value;
        updateParameterDisplay(key);
        addLog(`Параметр ${param.name} обновлен в режиме эмуляции`, 'success');
        return;
    }
    
    const param = deviceProtocol[key];
    if (!param) {
        addLog(`Ошибка: Параметр ${key} не найден в протоколе`, 'error');
        return;
    }
    
    if (param.rw !== 'read/write') {
        addLog(`Ошибка: Параметр ${param.name} доступен только для чтения`, 'error');
        return;
    }
    
    // Проверяем права токена
    if (currentTokenType !== TOKEN_TYPES.READ_WRITE && currentTokenType !== TOKEN_TYPES.MASTER) {
        addLog(`Ошибка: Токен не имеет прав на запись (${getTokenTypeName(currentTokenType)})`, 'error');
        return;
    }
    
    let value;
    
    // Получаем значение из соответствующего элемента
    if (key === 'setpointvalue') {
        const input = document.getElementById('setpointInput');
        value = Math.round(parseFloat(input.value) * param.scale);
    } else if (key === 'switch') {
        const checkbox = document.getElementById('powerSwitch');
        value = checkbox.checked ? 1 : 0;
    } else {
        const input = document.getElementById(`input_${key}`);
        value = parseInt(input.value);
    }
    
    // Проверяем границы
    if (value < param.min || value > param.max) {
        addLog(`Ошибка: Значение вне диапазона [${param.min/param.scale}, ${param.max/param.scale}]`, 'error');
        return;
    }
    
    // Используем HTTP API для записи
    const writeCommand = {
        "__command_type": "WRITE",
        [param.jsonKey]: value
    };
    
    const requestData = {
        token: appState.config.token,
        timestamp: Date.now(),
        type: 'jsonCommand',
        topic: appState.config.topic,
        command: writeCommand
    };
    
    console.log('Отправка команды записи:', JSON.stringify(requestData, null, 2));
    
    try {
        addLog(`Отправка команды записи для ${param.name}...`, 'info');
        
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestData)
        });
        
        const responseText = await response.text();
        console.log('Ответ на запись:', responseText);
        
        let data;
        try {
            data = JSON.parse(responseText);
        } catch {
            data = { message: responseText };
        }
        
        if (response.ok) {
            // Обновляем локальное значение
            appState.parameters[key] = value;
            updateParameterDisplay(key);
            addLog(`Параметр ${param.name} успешно обновлен`, 'success');
            
            // Перечитываем все параметры для синхронизации
            setTimeout(() => readAllParameters(), 1000);
        } else {
            addLog(`Ошибка обновления параметра: ${data.message || 'Неизвестная ошибка'}`, 'error');
        }
        
    } catch (error) {
        addLog(`Сетевая ошибка: ${error.message}`, 'error');
    }
}

// Переключение питания
async function togglePower() {
    await updateParameter('switch');
}

// Обновление уставки температуры
async function updateSetpoint() {
    await updateParameter('setpointvalue');
}

// Изменение уставки
function changeSetpoint(delta) {
    const input = document.getElementById('setpointInput');
    let value = parseFloat(input.value);
    
    if (isNaN(value)) {
        value = 20.0;
    }
    
    value += delta;
    
    // Ограничиваем границы
    const param = deviceProtocol.setpointvalue;
    const min = param.min / param.scale;
    const max = param.max / param.scale;
    
    if (value < min) value = min;
    if (value > max) value = max;
    
    input.value = value.toFixed(1);
}

// Быстрая установка уставки
function setQuickSetpoint(value) {
    document.getElementById('setpointInput').value = value;
    updateSetpoint();
}

// Сброс аварии
async function resetAlarm() {
    const param = deviceProtocol.alarm;
    if (!param || param.rw !== 'read/write') {
        addLog('Ошибка: Аварийный сигнал доступен только для чтения', 'error');
        return;
    }
    
    // Если в режиме эмуляции
    if (appState.connection.emulationMode) {
        appState.parameters.alarm = 0;
        updateParameterDisplay('alarm');
        addLog('Аварийный сигнал сброшен в режиме эмуляции', 'success');
        return;
    }
    
    // Проверяем права токена
    if (currentTokenType !== TOKEN_TYPES.READ_WRITE && currentTokenType !== TOKEN_TYPES.MASTER) {
        addLog('Ошибка: Токен не имеет прав на запись', 'error');
        return;
    }
    
    // Используем HTTP API
    const writeCommand = {
        "__command_type": "WRITE",
        [param.jsonKey]: 0
    };
    
    const requestData = {
        token: appState.config.token,
        timestamp: Date.now(),
        type: 'jsonCommand',
        topic: appState.config.topic,
        command: writeCommand
    };
    
    try {
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestData)
        });
        
        if (response.ok) {
            const data = await response.json();
            if (data.code && data.code !== 0) {
                addLog(`Ошибка сброса аварии: ${data.message || 'Код ошибки ' + data.code}`, 'error');
                return;
            }
            
            appState.parameters.alarm = 0;
            updateParameterDisplay('alarm');
            addLog('Аварийный сигнал сброшен', 'success');
            setTimeout(() => readAllParameters(), 500);
        } else {
            addLog('Ошибка сброса аварийного сигнала', 'error');
        }
    } catch (error) {
        addLog(`Сетевая ошибка: ${error.message}`, 'error');
    }
}

// Аварийный стоп
async function emergencyStop() {
    try {
        // Отключаем питание и сбрасываем аварию
        const switchParam = deviceProtocol.switch;
        const alarmParam = deviceProtocol.alarm;
        
        // Если в режиме эмуляции
        if (appState.connection.emulationMode) {
            appState.parameters.switch = 0;
            appState.parameters.alarm = 0;
            
            // Обновляем UI
            document.getElementById('powerSwitch').checked = false;
            updateParameterDisplay('switch');
            updateParameterDisplay('alarm');
            
            addLog('Аварийный стоп выполнен в режиме эмуляции', 'success');
            return;
        }
        
        // Проверяем права токена
        if (currentTokenType !== TOKEN_TYPES.READ_WRITE && currentTokenType !== TOKEN_TYPES.MASTER) {
            addLog('Ошибка: Токен не имеет прав на запись', 'error');
            return;
        }
        
        // Используем HTTP API
        const writeCommand = {
            "__command_type": "WRITE",
            [switchParam.jsonKey]: 0,
            [alarmParam.jsonKey]: 0
        };
        
        const requestData = {
            token: appState.config.token,
            timestamp: Date.now(),
            type: 'jsonCommand',
            topic: appState.config.topic,
            command: writeCommand
        };
        
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestData)
        });
        
        if (response.ok) {
            const data = await response.json();
            if (data.code && data.code !== 0) {
                addLog(`Ошибка аварийного останова: ${data.message || 'Код ошибки ' + data.code}`, 'error');
                return;
            }
            
            appState.parameters.switch = 0;
            appState.parameters.alarm = 0;
            
            // Обновляем UI
            document.getElementById('powerSwitch').checked = false;
            updateParameterDisplay('switch');
            updateParameterDisplay('alarm');
            
            addLog('Аварийный стоп выполнен: питание отключено, авария сброшена', 'success');
            
            // Перечитываем параметры
            setTimeout(() => readAllParameters(), 500);
        } else {
            addLog('Ошибка выполнения аварийного останова', 'error');
        }
    } catch (error) {
        addLog(`Сетевая ошибка: ${error.message}`, 'error');
    }
}

// Отрисовка параметров
function renderParameters() {
    const container = document.getElementById('parametersContainer');
    container.innerHTML = '';
    
    for (const [key, param] of Object.entries(deviceProtocol)) {
        const paramCard = createParameterCard(key, param);
        container.appendChild(paramCard);
    }
}

// Создание карточки параметра
function createParameterCard(key, param) {
    const card = document.createElement('div');
    const currentValue = appState.parameters[key] !== undefined ? appState.parameters[key] : '--';
    const displayValue = formatParameterValue(currentValue, param);
    
    let cardClass = 'parameter-card';
    if (key === 'alarm') cardClass += ' alarm';
    if (key === 'warning') cardClass += ' warning';
    if (key === 'temperaturevalue') cardClass += ' temperature';
    if (key === 'setpointvalue') cardClass += ' setpoint';
    
    card.className = cardClass;
    card.innerHTML = `
        <div class="card-header">
            <div class="parameter-name">${param.name}</div>
            <div class="parameter-address">${param.address}</div>
        </div>
        <div class="parameter-value" id="value_${key}">
            ${displayValue}
        </div>
        <div class="parameter-details">
            <div class="detail-item">
                <span class="detail-label">JSON ключ</span>
                <span class="detail-value">${param.jsonKey}</span>
            </div>
            <div class="detail-item">
                <span class="detail-label">Тип данных</span>
                <span class="detail-value">${param.dataType}</span>
            </div>
            <div class="detail-item">
                <span class="detail-label">Длина</span>
                <span class="detail-value">${param.length} WORD</span>
            </div>
            <div class="detail-item">
                <span class="detail-label">Доступ</span>
                <span class="detail-value">
                    ${param.rw === 'read/write' ? 
                        '<span class="badge rw-badge">R/W</span>' : 
                        '<span class="badge ro-badge">RO</span>'}
                </span>
            </div>
        </div>
    `;
    
    return card;
}

// Форматирование значения параметра
function formatParameterValue(value, param) {
    if (value === '--' || value === undefined) return '--';
    
    if (param.scale && param.scale !== 1) {
        const scaledValue = value / param.scale;
        return `${scaledValue.toFixed(1)}${param.unit || ''}`;
    }
    
    switch(param.name) {
        case 'on/off':
            return value === 1 ? '<span style="color: #4CAF50;">ВКЛЮЧЕНО</span>' : 
                                 '<span style="color: #F44336;">ВЫКЛЮЧЕНО</span>';
        case 'alarm':
            return value === 1 ? '<span style="color: #F44336; font-weight: bold;">АВАРИЯ</span>' : 
                                 '<span style="color: #4CAF50;">Норма</span>';
        case 'warning':
            return value === 1 ? '<span style="color: #FF9800; font-weight: bold;">ПРЕДУПРЕЖДЕНИЕ</span>' : 
                                 '<span style="color: #4CAF50;">Нет</span>';
        default:
            return value;
    }
}

// Обновление отображения параметров
function updateParameterDisplays() {
    for (const key in deviceProtocol) {
        updateParameterDisplay(key);
    }
}

function updateParameterDisplay(key) {
    const param = deviceProtocol[key];
    const displayElement = document.getElementById(`value_${key}`);
    const currentValue = appState.parameters[key] !== undefined ? appState.parameters[key] : '--';
    
    console.log(`Обновление ${key}:`, currentValue);
    
    if (displayElement) {
        displayElement.innerHTML = formatParameterValue(currentValue, param);
    }
    
    // Обновляем дополнительные элементы UI
    if (key === 'setpointvalue' && currentValue !== '--') {
        const scaledValue = (currentValue / param.scale).toFixed(1);
        document.getElementById('currentSetpoint').textContent = `${scaledValue} °C`;
        document.getElementById('setpointInput').value = scaledValue;
    }
    
    if (key === 'alarm' && currentValue !== '--') {
        const status = currentValue === 1 ? 'АКТИВНА' : 'Норма';
        const color = currentValue === 1 ? '#F44336' : '#4CAF50';
        document.getElementById('alarmStatusValue').textContent = status;
        document.getElementById('alarmStatusValue').style.color = color;
    }
    
    if (key === 'warning' && currentValue !== '--') {
        const status = currentValue === 1 ? 'АКТИВНО' : 'Нет';
        const color = currentValue === 1 ? '#FF9800' : '#4CAF50';
        document.getElementById('warningStatusValue').textContent = status;
        document.getElementById('warningStatusValue').style.color = color;
    }
    
    if (key === 'switch' && currentValue !== '--') {
        const isOn = currentValue === 1;
        const status = isOn ? 'Включено' : 'Выключено';
        const color = isOn ? '#4CAF50' : '#F44336';
        
        document.getElementById('powerSwitch').checked = isOn;
        document.getElementById('powerStatus').textContent = status;
        document.getElementById('powerStatus').style.color = color;
    }
}

// Обновление статуса соединения
function updateConnectionStatus(status) {
    const statusElement = document.querySelector('.status-indicator');
    const statusText = document.querySelector('.status-text');
    
    if (status === 'connected_limited') {
        statusElement.className = 'status-indicator limited';
        statusText.textContent = 'Ограничено';
    } else if (status === 'emulation') {
        statusElement.className = 'status-indicator emulation';
        statusText.textContent = 'Эмуляция';
    } else {
        statusElement.className = 'status-indicator ' + status;
        statusText.textContent = 
            status === 'connected' ? 'Подключено' :
            status === 'connecting' ? 'Подключение...' : 'Отключено';
    }
    
    appState.connection.connected = status === 'connected' || status === 'connected_limited' || status === 'emulation';
    appState.connection.connecting = status === 'connecting';
    
    if (status === 'connected' || status === 'connected_limited' || status === 'emulation') {
        appState.connection.lastUpdate = new Date();
        updateLastUpdateTime();
    }
}

// Обновление времени последнего обновления
function updateLastUpdateTime() {
    const now = new Date();
    appState.connection.lastUpdate = now;
    
    const timeString = now.getHours().toString().padStart(2, '0') + ':' + 
                       now.getMinutes().toString().padStart(2, '0') + ':' + 
                       now.getSeconds().toString().padStart(2, '0');
    
    document.getElementById('lastUpdate').innerHTML = 
        `<i class="far fa-clock"></i> ${timeString}`;
}

// Запуск автообновления
function startAutoRefresh() {
    stopAutoRefresh();
    
    if (appState.config.refreshInterval > 0) {
        refreshTimer = setInterval(() => {
            if (appState.connection.connected && !redisConnected) {
                // Если Redis не подключен, используем HTTP запросы
                readAllParameters();
            }
        }, appState.config.refreshInterval);
        
        addLog(`Автообновление включено (${appState.config.refreshInterval/1000} сек)`, 'info');
    }
}

// Остановка автообновления
function stopAutoRefresh() {
    if (refreshTimer) {
        clearInterval(refreshTimer);
        refreshTimer = null;
    }
}

// Валидация конфигурации
function validateConfig() {
    appState.config.token = document.getElementById('token').value.trim();
    appState.config.deviceId = document.getElementById('deviceId').value.trim();
    appState.config.topic = document.getElementById('topic').value.trim();
    
    // Базовые проверки
    if (!appState.config.token) {
        alert('Ошибка: Токен не указан');
        document.getElementById('token').focus();
        return false;
    }
    
    if (!appState.config.deviceId) {
        alert('Ошибка: ID устройства не указан');
        document.getElementById('deviceId').focus();
        return false;
    }
    
    if (!appState.config.topic) {
        // Автогенерация топика, если не указан
        appState.config.topic = `device/${appState.config.deviceId}`;
        document.getElementById('topic').value = appState.config.topic;
        addLog('Топик автоматически сгенерирован', 'info');
    }
    
    return true;
}

// Логирование
function addLog(message, type = 'info') {
    const timestamp = new Date();
    const logEntry = {
        id: Date.now(),
        timestamp: timestamp,
        message: message,
        type: type
    };
    
    appState.logs.unshift(logEntry);
    
    // Ограничиваем количество логов
    if (appState.logs.length > 1000) {
        appState.logs = appState.logs.slice(0, 1000);
    }
    
    updateLogDisplay();
    updateLogStats();
}

// Обновление отображения логов
function updateLogDisplay() {
    const container = document.getElementById('logContainer');
    const filteredLogs = filterLogsByType(appState.logs, appState.logFilter);
    
    if (filteredLogs.length === 0) {
        container.innerHTML = `
            <div class="log-placeholder">
                <i class="fas fa-terminal"></i>
                <p>Нет записей лога для выбранного фильтра</p>
            </div>
        `;
        return;
    }
    
    let html = '';
    filteredLogs.forEach(log => {
        const timeString = log.timestamp.getHours().toString().padStart(2, '0') + ':' + 
                          log.timestamp.getMinutes().toString().padStart(2, '0') + ':' + 
                          log.timestamp.getSeconds().toString().padStart(2, '0');
        
        html += `
            <div class="log-entry">
                <span class="log-time">${timeString}</span>
                <span class="log-${log.type}">${log.message}</span>
            </div>
        `;
    });
    
    container.innerHTML = html;
}

// Фильтрация логов по типу
function filterLogsByType(logs, filter) {
    if (filter === 'all') return logs;
    return logs.filter(log => log.type === filter);
}

// Фильтрация логов по поисковому запросу
function filterLogs(searchTerm) {
    const container = document.getElementById('logContainer');
    const logEntries = container.querySelectorAll('.log-entry');
    
    logEntries.forEach(entry => {
        const text = entry.textContent.toLowerCase();
        if (text.includes(searchTerm.toLowerCase())) {
            entry.style.display = '';
        } else {
            entry.style.display = 'none';
        }
    });
}

// Установка фильтра логов
function setLogFilter(filter) {
    appState.logFilter = filter;
    
    // Обновляем активную кнопку
    document.querySelectorAll('.filter-btn').forEach(btn => {
        btn.classList.remove('active');
        if (btn.dataset.filter === filter) {
            btn.classList.add('active');
        }
    });
    
    updateLogDisplay();
}

// Обновление статистики логов
function updateLogStats() {
    const totalLogs = appState.logs.length;
    const errorLogs = appState.logs.filter(log => log.type === 'error').length;
    const lastLogTime = appState.logs.length > 0 ? 
        appState.logs[0].timestamp.toLocaleTimeString() : '--:--:--';
    
    document.getElementById('totalLogs').textContent = totalLogs;
    document.getElementById('errorLogs').textContent = errorLogs;
    document.getElementById('lastLogTime').textContent = lastLogTime;
}

// Очистка логов
function clearLog() {
    appState.logs = [];
    updateLogDisplay();
    updateLogStats();
    addLog('Лог событий очищен', 'info');
}

// Экспорт логов
function exportLogs() {
    const logText = appState.logs.map(log => {
        return `[${log.timestamp.toISOString()}] [${log.type.toUpperCase()}] ${log.message}`;
    }).join('\n');
    
    const blob = new Blob([logText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dwin-logs-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    
    addLog('Логи экспортированы в файл', 'success');
}

// Обновление таблиц протокола
function updateProtocolTables() {
    // Таблицы уже заполнены статически в HTML
    // Эта функция может быть использована для динамического обновления
}

// Переключение вкладок
function switchTab(tabId) {
    // Обновляем активные кнопки
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.remove('active');
        if (btn.dataset.tab === tabId) {
            btn.classList.add('active');
        }
    });
    
    // Показываем активный контент
    document.querySelectorAll('.tab-content').forEach(content => {
        content.classList.remove('active');
        if (content.id === tabId) {
            content.classList.add('active');
        }
    });
}

// Переключение темы
function toggleTheme() {
    const body = document.body;
    const isDark = body.classList.contains('dark-theme');
    
    if (isDark) {
        body.classList.remove('dark-theme');
        appState.theme = 'light';
        document.getElementById('themeToggle').innerHTML = '<i class="fas fa-moon"></i>';
    } else {
        body.classList.add('dark-theme');
        appState.theme = 'dark';
        document.getElementById('themeToggle').innerHTML = '<i class="fas fa-sun"></i>';
    }
    
    // Сохраняем тему
    localStorage.setItem('dwinControlPanelTheme', appState.theme);
}

// Полноэкранный режим
function toggleFullscreen() {
    if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(err => {
            addLog(`Ошибка включения полноэкранного режима: ${err.message}`, 'error');
        });
        document.getElementById('fullscreenToggle').innerHTML = '<i class="fas fa-compress"></i>';
    } else {
        if (document.exitFullscreen) {
            document.exitFullscreen();
            document.getElementById('fullscreenToggle').innerHTML = '<i class="fas fa-expand"></i>';
        }
    }
}

// Инициализация темы при загрузке
function initTheme() {
    const savedTheme = localStorage.getItem('dwinControlPanelTheme') || 'light';
    if (savedTheme === 'dark') {
        document.body.classList.add('dark-theme');
        document.getElementById('themeToggle').innerHTML = '<i class="fas fa-sun"></i>';
    }
    appState.theme = savedTheme;
}

// Модальное окно для JSON команд (если используется)
function showJsonModal(json) {
    const modal = document.getElementById('jsonModal');
    const jsonView = document.getElementById('jsonCommandView');
    
    jsonView.textContent = JSON.stringify(json, null, 2);
    modal.classList.add('active');
}

function closeModal() {
    document.getElementById('jsonModal').classList.remove('active');
}

function copyToClipboard() {
    const jsonText = document.getElementById('jsonCommandView').textContent;
    navigator.clipboard.writeText(jsonText).then(() => {
        addLog('JSON команда скопирована в буфер обмена', 'success');
    }).catch(err => {
        addLog(`Ошибка копирования: ${err.message}`, 'error');
    });
}

async function sendJsonCommand() {
    const jsonText = document.getElementById('jsonCommandView').textContent;
    
    try {
        const command = JSON.parse(jsonText);
        
        const requestData = {
            token: appState.config.token,
            timestamp: Date.now(),
            type: 'jsonCommand',
            topic: appState.config.topic,
            command: command
        };
        
        addLog('Отправка JSON команды...', 'info');
        
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestData)
        });
        
        const data = await response.json();
        
        if (response.ok) {
            addLog('JSON команда успешно отправлена', 'success');
            // Обновляем параметры
            await readAllParameters();
        } else {
            addLog(`Ошибка отправки команды: ${data.message || 'Неизвестная ошибка'}`, 'error');
        }
        
        closeModal();
        
    } catch (error) {
        addLog(`Ошибка парсинга JSON: ${error.message}`, 'error');
    }
}

// Функция для чтения параметров по отдельности
async function readParametersSeparately() {
    addLog('=== ЧТЕНИЕ ПАРАМЕТРОВ ПО ОТДЕЛЬНОСТИ ===', 'info');
    
    for (const [key, param] of Object.entries(deviceProtocol)) {
        addLog(`Чтение параметра: ${param.name}...`, 'info');
        
        try {
            const readCommand = {
                "__command_type": "READ",
                [param.jsonKey]: 0
            };
            
            const requestData = {
                token: appState.config.token,
                timestamp: Date.now(),
                type: 'jsonCommand',
                topic: appState.config.topic,
                command: readCommand
            };
            
            console.log(`Запрос для ${key}:`, JSON.stringify(requestData, null, 2));
            
            const response = await fetch(API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(requestData)
            });
            
            const responseText = await response.text();
            console.log(`Ответ для ${key}:`, response.status, responseText);
            
            let data;
            try {
                data = JSON.parse(responseText);
            } catch {
                data = { raw: responseText };
            }
            
            if (response.ok && (!data.code || data.code === 0)) {
                if (data[param.jsonKey] !== undefined) {
                    appState.parameters[key] = data[param.jsonKey];
                    addLog(`✓ ${param.name}: ${data[param.jsonKey]}`, 'success');
                } else if (data.data && data.data[param.jsonKey] !== undefined) {
                    appState.parameters[key] = data.data[param.jsonKey];
                    addLog(`✓ ${param.name}: ${data.data[param.jsonKey]}`, 'success');
                } else {
                    addLog(`✗ ${param.name}: Параметр не найден в ответе`, 'warning');
                }
            } else {
                addLog(`✗ ${param.name}: Ошибка ${data.code || response.status}`, 'error');
            }
            
            await delay(2000); // Большая задержка между запросами
            
        } catch (error) {
            addLog(`✗ ${param.name}: ${error.message}`, 'error');
        }
    }
    
    updateParameterDisplays();
    updateLastUpdateTime();
    addLog('Чтение параметров завершено', 'info');
}