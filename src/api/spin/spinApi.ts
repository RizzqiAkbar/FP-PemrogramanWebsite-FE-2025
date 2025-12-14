import api from "@/api/axios";

const BASE_URL = "/api/game/game-type/spin-the-wheel";

// Tipe data respon dari Backend
export interface SpinQuestionResponse {
  questionIndex: number;
  question: string;
  options: string[];
  // Backend Public tidak kirim answerIndex
}

export interface AnswerResponse {
  isCorrect: boolean;
  score: number; // Score yang didapat (0 atau 20)
  correctAnswerIndex: number;
}

export interface LeaderboardItem {
  displayName: string; // sesuaikan dengan respon backend (bisa user.username)
  score: number;
  timeSpent: number;
  user?: {
    username: string;
    profile_picture: string | null;
  }
}

export const spinApi = {
  // 1. Load Game Data (Public)
  getGamePublic: async (gameId: string) => {
    // public endpoint: avoid sending auth header by requesting with X-Skip-Auth
    console.debug('[spinApi] getGamePublic request', { gameId });
    const res = await api.get(`${BASE_URL}/${gameId}/play/public`, { headers: { 'X-Skip-Auth': '1' } });
    // Normalize questions to expected FE shape so the Spin page can reliably
    // use `question` and `options: string[]` regardless of backend variation
    const payload = res.data.data as any;
    if (Array.isArray(payload?.questions)) {
      payload.questions = payload.questions.map((q: any) => {
        // already matches shape
        if (typeof q.question === 'string' && Array.isArray(q.options)) return q;

        // Quiz-like question shape -> convert to spin-like
        if (q.question_text && Array.isArray(q.answers)) {
          return {
            question: q.question_text,
            options: q.answers.map((a: any) => a.answer_text ?? String(a)),
            // Don't include answerIndex (public), but keep it if present
            ...(typeof q.answer_index !== 'undefined' ? { answerIndex: q.answer_index } : {}),
          };
        }

        // Fallback: try to map common keys
        return {
          question: q.question ?? q.question_text ?? 'Untitled',
          options: q.options?.map((o: any) => (typeof o === 'string' ? o : o?.answer_text ?? String(o))) ?? [],
          ...(typeof q.answerIndex !== 'undefined' ? { answerIndex: q.answerIndex } : {}),
        };
      });
    }

    return payload;
  },

  // 2. Spin (Request Soal Random)
  spin: async (gameId: string) => {
    console.debug('[spinApi] spin request', { gameId });
    try {
      // This endpoint is public; do not send the Authorization header to avoid 401
      const res = await api.post(`${BASE_URL}/${gameId}/play/spin`, undefined, { headers: { 'X-Skip-Auth': '1' } });
      console.debug('[spinApi] spin response', res.data);
      const payload = res.data.data as any;
      // Support both camelCase and snake_case field names
      if (typeof payload.question_index === 'number' && typeof payload.questionIndex === 'undefined') {
        payload.questionIndex = payload.question_index;
      }
      // Normalize question/option shape: backend might use `question_text` and `answers` like Quiz
      if (typeof payload.question_text === 'string') {
        payload.question = payload.question_text;
      }
      if (Array.isArray(payload?.answers) && !Array.isArray(payload?.options)) {
        payload.options = payload.answers.map((a: any) => a.answer_text ?? String(a));
      }
      // Normalize options to string[] -> sometimes backend returns objects like { answer_text }
      if (Array.isArray(payload?.options)) {
        payload.options = payload.options.map((opt: any) => typeof opt === 'string' ? opt : (opt.answer_text ?? String(opt)));
      }
      return payload as SpinQuestionResponse;
    } catch (err) {
      console.error('[spinApi] spin error', err);
      throw err;
    }
  },

  // 3. Submit Jawaban (Validasi ke Backend)
  submitAnswer: async (gameId: string, payload: { questionIndex: number; answerIndex: number }) => {
    const res = await api.post(`${BASE_URL}/${gameId}/play/answer`, payload, { headers: { 'X-Skip-Auth': '1' } });
    return res.data.data as AnswerResponse;
  },

  // 4. Finish Game (Kirim Total Score)
  finishGame: async (gameId: string, payload: { score: number; timeSpent: number }) => {
    // Backend expects keys: totalScore, totalTimeTaken
    const mapped = { totalScore: payload.score, totalTimeTaken: payload.timeSpent };
    const res = await api.post(`${BASE_URL}/${gameId}/play/finish`, mapped, { headers: { 'X-Skip-Auth': '1' } });
    return res.data;
  },

  // 5. Get Leaderboard
  getLeaderboard: async (gameId: string) => {
    const res = await api.get(`${BASE_URL}/${gameId}/leaderboard`, { headers: { 'X-Skip-Auth': '1' } });
    return res.data.data as LeaderboardItem[];
  },
};