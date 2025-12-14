const fetch = require('node-fetch');

const API = process.env.VITE_API_URL || 'http://localhost:4000';
const GAME_ID = process.env.GAME_ID_TEST;

if (!GAME_ID) {
  console.error('Please set GAME_ID_TEST env var to a valid game id');
  process.exit(1);
}

(async () => {
  try {
    const publicRes = await fetch(`${API}/api/game/game-type/spin-the-wheel/${GAME_ID}/play/public`);
    const publicJson = await publicRes.json();
    console.log('public', publicJson);

    const spinRes = await fetch(`${API}/api/game/game-type/spin-the-wheel/${GAME_ID}/play/spin`, { method: 'POST' });
    const spinJson = await spinRes.json();
    console.log('spin', spinJson);

    const answerPayload = { questionIndex: spinJson.data.questionIndex, answerIndex: 0 };
    const ansRes = await fetch(`${API}/api/game/game-type/spin-the-wheel/${GAME_ID}/play/answer`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(answerPayload) });
    const ansJson = await ansRes.json();
    console.log('answer', ansJson);
  } catch (e) {
    console.error('Error testing spin API', e);
  }
})();
