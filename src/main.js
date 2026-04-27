'use strict';
const ari = require('ari-client');
const fs = require('fs/promises');
const { randomUUID } = require('crypto');
const { logger, config, ttsApiPool } = require('./utility'); // Utility module for logger, config, and TTS API pool tokeep main file clean and organized

async function cleanup(channel, filePath, state) {
    if(state.done) return true; // If cleanup has already been done, skip to prevent multiple attempts
    state.done = true; // Mark cleanup as done to prevent multiple attempts    
    try {
        if (filePath) {
            await fs.unlink(filePath).catch(err => { if(err && err.code !== 'ENOENT') throw err; }); // Ignore file not found error, but log any other errors
            logger.info(`Temporary file ${filePath} deleted for channel ${channel.id}`);
        }
    } catch (err) {
        logger.error(err.message, `Error deleting temporary file ${filePath} for channel ${channel.id}:`);
    } finally {
       await channel.continueInDialplan({
            channelId: channel.id,
        }).catch(err => {
            logger.error(err.message, `Error continuing in dialplan for channel ${channel.id}:`);
        });
    }
    return true; // Return true to indicate cleanup is complete
}

async function startApp() {
    try {
        let client = await ari.connect(config.ariUrl, config.ariUsername, config.ariPassword);
        logger.info('Connected to ARI');

        // Bind the Event Handler for StasisStart
        client.on('StasisStart', async (event, channel) => {
            let tmpFilePath;
            let state = { done: false };
            try {
                let [text, lang, gender, sayAs] = event.args;
                logger.info(`Channel ${channel.id} entered Stasis application with args: ${event.args.join(', ')}`);

                // Missing required arguments, log error and continue in dialplan    
                if (!text || !lang || !gender) {
                    logger.error(`Missing required args channel ${channel.id}`);
                    await channel.continueInDialplan({
                        channelId: channel.id,
                    });
                    return;
                }

                await channel.answer();
                sayAs = sayAs ? decodeURIComponent(sayAs) : ""; // Decode sayAs if it exists
                logger.info(`Channel ${channel.id} Answered`);

                const ttsPath = `/api/TextToSpeech/TextToSpeechDownload?TransID=1234&Text=${encodeURIComponent(text)}&Lang_Code=${encodeURIComponent(lang)}&Voice_Name=${encodeURIComponent(gender)}&Say_As=${encodeURIComponent(sayAs)}`;
                logger.info(`TTS request URL: ${config.ttsApiBaseUrl}${ttsPath}`);

                const response = await ttsApiPool.request({
                    method: 'GET',
                    path: ttsPath,
                    headersTimeout: "2000", // Time to wait for response headers before aborting the request
                    bodyTimeout: "2000", // Time to wait for the response body before aborting
                });
                // if somehow file download failed 
                if (response.statusCode !== 200) {
                    logger.error(`TTS API request failed with status code: ${response.statusCode}`);
                    await response.body.dump(); // Clear the connection to return to pool
                    await channel.continueInDialplan({
                        channelId: channel.id,
                    });
                    return;
                }
                tmpFilePath = `/tmp/${randomUUID()}.wav`;
                await fs.writeFile(tmpFilePath, Buffer.from(await response.body.arrayBuffer()));
                let playback = await client.Playback();
                // Attach event listener for PlaybackFinished to ensure the temporary file is deleted and channel continues in dialplan after playback is done, preventing any hanging channels or resource leaks
                
                await playback.on('PlaybackFinished', async (event, playback) => {
                    logger.info(`Playback finished for channel ${channel.id}`);
                    await cleanup(channel, tmpFilePath,state);
                });

                await channel.play({ media: `sound:${(tmpFilePath.split('.'))[0]}` }, playback, async (err) => {
                    if (err) {
                        logger.error(err.message, `Error playing media on channel ${channel.id}:`);
                        await cleanup(channel, tmpFilePath,state); // Ensure cleanup is called even if playback fails
                    }
                });

            } catch (error) {
                    console.log(error);
		    logger.error(error.message, `Error handling StasisStart for channel ${channel.id}:`);
                if (!state.done) {
                    await cleanup(channel, tmpFilePath, state); // Ensure cleanup is called in case of any unforeseen errors to prevent hanging channels or resource leaks
                }
            }
        });


        // On End Call
        client.on('StasisEnd', (event, channel) => {
            logger.info(`Channel ${channel.id} left Stasis application`);
        });

        // Start the Stasis Application.
        client.start('google-tts');
        logger.info('Stasis application google-tts started');

    } catch (error) {
        logger.error(error.message, 'Error starting application');
        // process.exit(1);          
    }
}
startApp();
// Handle uncaught exceptions and unhandled promise rejections
process.on('uncaughtException', (error) => {
    logger.error(error.message, 'Uncaught Exception:');
    return process.exit(1);
});
