const pino = require('pino');
const { Pool } = require('undici');

// Initialize the logger with ISO timestamp and uppercase log levels
const logger = pino({
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
        level(label) {
            return { level: label.toUpperCase() };
        },
    }
});

// Configuration for ARI and TTS API
const config = {
    ariUrl: 'http://127.0.0.1:8088',
    ariUsername: 'ari-client',
    ariPassword: 'pass123',
    stasisApp: 'google-tts',
    ttsApiBaseUrl: 'http://172.17.204.65:9094',
    // ttsHeadersTimeout: Number(process.env.TTS_HEADERS_TIMEOUT ?? 10000),
    // ttsBodyTimeout: Number(process.env.TTS_BODY_TIMEOUT ?? 30000),
};

// Http client pool for TTS API
const ttsApiPool = new Pool(config.ttsApiBaseUrl,
    {
        pipelining: 1, //Maximum number of requests to send in parallel on a single connection
        connections: 10, // Maximum number of connections in the pool
        keepAliveTimeout: 10000,
    }
);

module.exports = {
    logger,
    config,
    ttsApiPool,
};  
