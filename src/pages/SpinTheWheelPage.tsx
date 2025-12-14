import { useState, useEffect, useRef } from "react";
import api from "@/api/axios";
import { useNavigate, useParams } from "react-router-dom";
import { spinApi, type SpinQuestionResponse, type LeaderboardItem } from "@/api/spin/spinApi";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardFooter } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Typography } from "@/components/ui/typography";
import { Loader2, Trophy, Volume2, VolumeX, RotateCw } from "lucide-react";
import toast from "react-hot-toast";
// --- CONFIGURATION ---
type GamePhase = "LOADING" | "READY" | "PLAYING" | "FINISHED";
// Palette for dynamic slices (repeating pattern)
const COLOR_PALETTE = ["blue", "yellow", "blue", "yellow", "blue", "yellow", "blue", "yellow"];
const DEFAULT_MAX_ROUNDS = 5;
// Color Helper
const getColorHex = (color: string) => {
    const map: Record<string, string> = { red: "#ef4444", blue: "#3b82f6", green: "#22c55e", yellow: "#eab308", purple: "#a855f7", orange: "#f97316", pink: "#ec4899", teal: "#14b8a6" };
    return map[color] || "#cbd5e1";
};
// Audio Helper
const playSound = (type: "spin" | "win" | "lose" | "click") => {
    const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;
    if (type === "spin") {
        osc.type = "square";
        osc.frequency.setValueAtTime(200, now);
        osc.frequency.exponentialRampToValueAtTime(50, now + 0.1);
        gain.gain.setValueAtTime(0.1, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.1);
        osc.start(now);
        osc.stop(now + 0.1);
    } else if (type === "win") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(400, now);
        osc.frequency.linearRampToValueAtTime(800, now + 0.1);
        gain.gain.setValueAtTime(0.2, now);
        gain.gain.linearRampToValueAtTime(0, now + 1);
        osc.start(now);
        osc.stop(now + 1);
    } else if (type === "lose") {
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(150, now);
        gain.gain.setValueAtTime(0.3, now);
        gain.gain.linearRampToValueAtTime(0, now + 0.5);
        osc.start(now);
        osc.stop(now + 0.5);
    }
};
export default function SpinTheWheelPage() {
    const { id } = useParams();
    const navigate = useNavigate();
    // State
    const [phase, setPhase] = useState<GamePhase>("LOADING");
    const [soundEnabled, setSoundEnabled] = useState(true);
    const [gameMeta, setGameMeta] = useState<any>(null);
    // Gameplay State
    const [score, setScore] = useState(0);
    const [currentRound, setCurrentRound] = useState(1);
    const [startTime, setStartTime] = useState<number>(0);
    // Ref to track latest score for async callbacks
    const scoreRef = useRef(0);
    useEffect(() => {
        scoreRef.current = score;
    }, [score]);
    // Wheel State
    const [isSpinning, setIsSpinning] = useState(false);
    const [wheelAngle, setWheelAngle] = useState(0);
    // Track question indices that have been used/answered
    const [usedQuestionIndices, setUsedQuestionIndices] = useState<number[]>([]);
    // Question State
    const [activeQuestion, setActiveQuestion] = useState<SpinQuestionResponse | null>(null);
    const [selectedAnswer, setSelectedAnswer] = useState<number | null>(null);
    const [isCheckingAnswer, setIsCheckingAnswer] = useState(false);
    const [answerFeedback, setAnswerFeedback] = useState<"correct" | "incorrect" | null>(null);
    const [correctAnswerIndex, setCorrectAnswerIndex] = useState<number | null>(null);
    // Leaderboard
    const [leaderboard, setLeaderboard] = useState<LeaderboardItem[]>([]);
    const normalizeQuestions = (questions: any[]) => {
        if (!Array.isArray(questions)) return [];
        return questions.map((q: any) => {
            if (typeof q.question === 'string' && Array.isArray(q.options)) return q;
            if (q.question_text && Array.isArray(q.answers)) {
                return {
                    question: q.question_text,
                    options: q.answers.map((a: any) => a.answer_text ?? String(a)),
                    answerIndex: typeof q.answer_index !== 'undefined' ? q.answer_index : q.answers.findIndex((a: any) => a.is_correct),
                };
            }
            return {
                question: q.question ?? q.question_text ?? 'Untitled',
                options: (q.options ?? (q.answers ? q.answers.map((a: any) => a.answer_text ?? String(a)) : [])),
                answerIndex: typeof q.answerIndex !== 'undefined' ? q.answerIndex : undefined,
            };
        });
    };
    useEffect(() => {
        if (!id) return;
        let mounted = true;
        let retries = 0;
        const load = async () => {
            try {
                console.debug('[FE] Spin Page load: fetching public metadata', { id });
                const data = await spinApi.getGamePublic(id);
                if (!mounted) return;
                const normalizedPayload = { ...data, questions: normalizeQuestions(data?.questions ?? []) };
                if (!Array.isArray(normalizedPayload.questions) || normalizedPayload.questions.length === 0) {
                    toast.error('Game has no questions.');
                    navigate('/');
                    return;
                }
                setGameMeta(normalizedPayload);
                setPhase('READY');
                setStartTime(Date.now());
            } catch (err) {
                console.error('[FE] failed to load game public data', err);
                const e = err as any;
                if (e?.response?.status === 404 || (e?.response?.data?.message || '').toLowerCase().includes('game not found')) {
                    try {
                        const all = await api.get('/api/game', { headers: { 'X-Skip-Auth': '1' } });
                        const games = all.data.data || [];
                        const found = games.find((g: any) => g.id === id);
                        if (found) {
                            const tpl = found.game_template || found.game_template_slug || found.game_template;
                            toast.error(`This is a '${tpl}' game - redirecting you to its page.`);
                            const route = tpl === 'spin-the-wheel' ? `/spin-the-wheel/play/${id}` : `/${tpl}/play/${id}`;
                            navigate(route);
                            return;
                        }
                    } catch (err2) {
                        console.warn('Failed to fetch game list', err2);
                    }
                }
                if (retries < 2) {
                    retries += 1;
                    setTimeout(load, 500 * retries);
                    return;
                }
                if (!mounted) return;
                toast.error("Game not found or server error.");
                setPhase('LOADING');
                navigate('/');
            }
        };
        load();
        return () => { mounted = false; };
    }, [id, navigate]);
    // Handler: Spin Wheel
    // DYNAMIC WHEEL LOGIC: Picks from remaining questions, targets specific slice
    const spinWheel = async () => {
        if (isSpinning || !id) return;
        if (phase !== 'READY') {
            toast.error('Game not ready.');
            return;
        }
        if (soundEnabled) playSound("click");
        setIsSpinning(true);
        // Get available indices
        const totalQuestions = gameMeta?.questions?.length ?? 0;
        const allIndices = Array.from({ length: totalQuestions }).map((_, i) => i);
        const availableIndices = allIndices.filter(i => !usedQuestionIndices.includes(i));
        if (availableIndices.length === 0) {
            toast('All questions answered. Finishing game...');
            setIsSpinning(false);
            handleFinishGame();
            return;
        }
        console.debug('[FE] User started spin', { gameId: id, round: currentRound, available: availableIndices.length });
        // Pick a random index from available indices
        const randomIndex = Math.floor(Math.random() * availableIndices.length);
        const selectedQuestionIndex = availableIndices[randomIndex];
        const targetSliceIndex = randomIndex;
        // Find the question object
        const questions = gameMeta?.questions ?? [];
        const payload = {
            questionIndex: selectedQuestionIndex,
            question: questions[selectedQuestionIndex].question,
            options: questions[selectedQuestionIndex].options
        };
        // Calculate Rotation
        const totalSlices = availableIndices.length;
        const sliceAngle = 360 / totalSlices;
        // TARGET LOGIC: Align center of target slice to -90 degrees (Top)
        const targetRotationBase = -((targetSliceIndex + 0.5) * sliceAngle);
        // Add multiple spins
        const spins = 5 * 360;
        // Calculate final target angle
        const currentAbs = wheelAngle;
        const desiredAbsMod = (targetRotationBase + 7200) % 360;
        const currentMod = (currentAbs % 360 + 360) % 360;
        const diff = desiredAbsMod - currentMod;
        const forwardDiff = (diff + 360) % 360;
        const targetAngle = currentAbs + spins + forwardDiff;
        const duration = 3000;
        const startTimeAnim = Date.now();
        const startAngle = wheelAngle;
        let lastSoundTime = 0;
        const animate = () => {
            const elapsed = Date.now() - startTimeAnim;
            const progress = Math.min(elapsed / duration, 1);
            const easeOut = 1 - Math.pow(1 - progress, 3);
            const currentAngle = startAngle + (targetAngle - startAngle) * easeOut;
            if (soundEnabled && progress < 0.9) {
                if (Date.now() - lastSoundTime > (100 + (progress * 300))) {
                    playSound("spin");
                    lastSoundTime = Date.now();
                }
            }
            setWheelAngle(currentAngle);
            if (progress < 1) {
                requestAnimationFrame(animate);
            } else {
                // Animation finished
                setActiveQuestion(payload as SpinQuestionResponse);
                setPhase('PLAYING');
                setIsSpinning(false);
                setSelectedAnswer(null);
                setAnswerFeedback(null);
                setCorrectAnswerIndex(null);
            }
        };
        requestAnimationFrame(animate);
    };
    // Handler: Submit Answer
    const handleSubmitAnswer = async () => {
        if (!id || !activeQuestion || selectedAnswer === null) return;
        setIsCheckingAnswer(true);
        try {
            const res = await spinApi.submitAnswer(id, {
                questionIndex: activeQuestion.questionIndex,
                answerIndex: selectedAnswer
            });
            // Update UI based on result
            setCorrectAnswerIndex(res.correctAnswerIndex);
            if (res.isCorrect) {
                setAnswerFeedback("correct");
                setScore(prev => prev + res.score);
                if (soundEnabled) playSound("win");
            } else {
                setAnswerFeedback("incorrect");
                if (soundEnabled) playSound("lose");
            }
            // Mark used - this will trigger a re-render with fewer slices next time
            setUsedQuestionIndices((prevUsed) => {
                const nextUsed = prevUsed.includes(activeQuestion.questionIndex) ? prevUsed : [...prevUsed, activeQuestion.questionIndex];
                return nextUsed;
            });
            // Delay before next round
            setTimeout(() => {
                handleNextRound();
            }, 2000);
        } catch (err) {
            console.error(err);
            toast.error("Failed to submit answer.");
        } finally {
            setIsCheckingAnswer(false);
        }
    };
    const handleNextRound = () => {
        setActiveQuestion(null); // Close modal
        setCorrectAnswerIndex(null);
        setSelectedAnswer(null);
        setAnswerFeedback(null);
        if (currentRound >= (gameMeta?.totalRounds ?? DEFAULT_MAX_ROUNDS)) {
            handleFinishGame();
        } else {
            setCurrentRound((prev) => prev + 1);
            setPhase('READY');
            setIsSpinning(false);
        }
    };
    const handleFinishGame = async () => {
        if (!id) return;
        const timeSpent = Math.floor((Date.now() - startTime) / 1000);
        setPhase("FINISHED");
        try {
            // Use scoreRef.current to get the absolutely latest score (synced via useEffect)
            // This fixes the stale closure bug where 'score' would be the value from previous render
            const finalScore = scoreRef.current;
            await spinApi.finishGame(id, { score: finalScore, timeSpent });
            const lb = await spinApi.getLeaderboard(id);
            setLeaderboard(lb);
            try {
                await api.post('/api/game/play-count', { game_id: id });
            } catch (err) {
                console.warn('Failed to update play count', err);
            }
        } catch (err) {
            console.error(err);
            toast.error("Failed to save score.");
        }
    };
    // --- RENDER ---
    if (phase === "LOADING") {
        return <div className="h-screen w-full flex items-center justify-center"><Loader2 className="animate-spin w-10 h-10" /></div>;
    }
    // GAME OVER / LEADERBOARD View
    if (phase === "FINISHED") {
        return (
            <div className="bg-slate-50 min-h-screen font-sans flex flex-col items-center justify-center p-6">
                <Card className="w-full max-w-2xl shadow-xl border-none">
                    <CardHeader className="text-center bg-blue-600 text-white rounded-t-xl py-8">
                        <Trophy className="w-16 h-16 mx-auto text-yellow-400 mb-4" />
                        <Typography variant="h2" className="text-yellow-400">GAME OVER</Typography>
                        <Typography variant="p" className="text-slate-300">Your Final Score</Typography>
                        <Typography variant="h1" className="text-5xl font-bold mt-2">{score}</Typography>
                    </CardHeader>
                    <CardContent className="p-6">
                        <Typography variant="h4" className="mb-4 text-center">Leaderboard</Typography>
                        <div className="max-h-[300px] overflow-y-auto">
                            {leaderboard.length === 0 ? (
                                <p className="text-center text-muted-foreground">No data yet.</p>
                            ) : (
                                <table className="w-full text-sm">
                                    <thead className="bg-slate-100">
                                        <tr>
                                            <th className="p-3 text-left">#</th>
                                            <th className="p-3 text-left">Player</th>
                                            <th className="p-3 text-right">Score</th>
                                            <th className="p-3 text-right">Time</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {leaderboard.map((item, idx) => (
                                            <tr key={idx} className="border-b last:border-0">
                                                <td className="p-3 font-bold">{idx + 1}</td>
                                                <td className="p-3 flex items-center gap-2">
                                                    {item.user?.username || item.displayName || "User"}
                                                </td>
                                                <td className="p-3 text-right font-bold text-primary">{item.score}</td>
                                                <td className="p-3 text-right text-muted-foreground">{item.timeSpent}s</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    </CardContent>
                    <CardFooter className="p-4 bg-slate-50 rounded-b-xl flex justify-center">
                        <Button onClick={() => navigate("/")}>Back to Home</Button>
                    </CardFooter>
                </Card>
            </div>
        );
    }
    // MAIN GAME View
    return (
        <div className="min-h-screen bg-white text-slate-900 p-4 flex flex-col items-center overflow-x-hidden relative">
            {/* Header */}
            <div className="flex justify-between items-center w-full max-w-5xl mb-8 bg-blue-50 p-4 rounded-xl border border-blue-100 backdrop-blur-sm mt-4">
                <div className="flex items-center gap-3">
                    <Button size="sm" variant="ghost" onClick={() => navigate('/')} className="text-slate-900 hover:bg-blue-100">
                        ← Back
                    </Button>
                </div>
                <div>
                    <Typography variant="h4" className="text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-purple-400 font-bold">
                        {gameMeta?.name || "Spin The Wheel"}
                    </Typography>
                    <div className="flex items-center gap-4 text-sm text-slate-300 mt-1">
                        <span className="bg-blue-900/50 px-2 py-0.5 rounded border border-blue-800">
                            Round {currentRound} / {gameMeta?.totalRounds ?? DEFAULT_MAX_ROUNDS}
                        </span>
                    </div>
                </div>
                <div className="flex items-center gap-4">
                    <div className="text-right">
                        <p className="text-xs text-slate-400 uppercase font-bold">Score</p>
                        <p className="text-3xl font-bold text-green-400">{score}</p>
                    </div>
                    <Button variant="ghost" size="icon" onClick={() => setSoundEnabled(!soundEnabled)} className="hover:bg-white/10 text-white rounded-full">
                        {soundEnabled ? <Volume2 /> : <VolumeX />}
                    </Button>
                </div>
            </div>
            {/* Wheel Config */}
            <div className="relative mb-10 group">
                <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-5 z-20">
                    <div className="w-0 h-0 border-l-[20px] border-l-transparent border-r-[20px] border-r-transparent border-t-[40px] border-t-yellow-400 drop-shadow-md" />
                </div>
                <div className="relative w-[300px] h-[300px] md:w-[450px] md:h-[450px]">
                    <svg
                        viewBox="0 0 200 200"
                        className="w-full h-full drop-shadow-2xl"
                        style={{
                            transform: `rotate(${wheelAngle}deg)`,
                            transition: isSpinning ? "none" : "transform 0.1s ease-out"
                        }}
                    >
                        {(() => {
                            // DYNAMIC SLICES: Render only available questions
                            const questions = gameMeta?.questions ?? [];
                            const availableIndices = questions.map((_, i) => i).filter(i => !usedQuestionIndices.includes(i));
                            const total = availableIndices.length;
                            if (total === 0) return null;
                            return availableIndices.map((qIdx, index) => {
                                const anglePerItem = 360 / total;
                                const startAngle = (index * anglePerItem - 90) * (Math.PI / 180);
                                const endAngle = ((index + 1) * anglePerItem - 90) * (Math.PI / 180);
                                const x1 = 100 + 100 * Math.cos(startAngle);
                                const y1 = 100 + 100 * Math.sin(startAngle);
                                const x2 = 100 + 100 * Math.cos(endAngle);
                                const y2 = 100 + 100 * Math.sin(endAngle);
                                const midAngle = (startAngle + endAngle) / 2;
                                const textX = 100 + 75 * Math.cos(midAngle);
                                const textY = 100 + 75 * Math.sin(midAngle);
                                const textRotation = (midAngle * 180 / Math.PI) + 90;
                                const q = questions[qIdx]?.question;
                                const label = typeof q === 'string' ? (q.length > 16 ? q.substring(0, 13) + '...' : q) : '???';
                                // Color recycling
                                const color = COLOR_PALETTE[index % COLOR_PALETTE.length];
                                return (
                                    <g key={qIdx}>
                                        <path d={total === 1 ? `M 100 100 L 100 0 A 100 100 0 1 1 99.99 0 Z` : `M 100 100 L ${x1} ${y1} A 100 100 0 0 1 ${x2} ${y2} Z`} fill={getColorHex(color)} stroke="#0f172a" strokeWidth="1" />
                                        <text x={textX} y={textY} fill="white" fontSize="7" fontWeight="800" textAnchor="middle" dominantBaseline="middle" transform={`rotate(${textRotation}, ${textX}, ${textY})`} style={{ textShadow: "1px 1px 2px rgba(0,0,0,0.5)" }}>
                                            {label}
                                        </text>
                                    </g>
                                );
                            });
                        })()}
                    </svg>
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-16 h-16 md:w-20 md:h-20 bg-slate-900 rounded-full border-4 border-yellow-400 shadow-xl flex items-center justify-center z-10">
                        <RotateCw className={`w-8 h-8 md:w-10 md:h-10 text-white ${isSpinning ? "animate-spin" : ""}`} />
                    </div>
                </div>
            </div>
            {/* Controls */}
            <div className="w-full max-w-sm space-y-4 text-center px-4">
                <Button
                    className="w-full py-8 text-2xl font-black italic tracking-wider bg-gradient-to-r from-yellow-500 to-orange-600 hover:from-yellow-400 hover:to-orange-500 shadow-lg transform transition active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl text-white border-none"
                    onClick={spinWheel}
                    disabled={isSpinning || currentRound > (gameMeta?.totalRounds ?? DEFAULT_MAX_ROUNDS)}
                >
                    {isSpinning ? "SPINNING..." : "SPIN!"}
                </Button>
            </div>
            {/* --- QUESTION MODAL --- */}
            <Dialog open={!!activeQuestion} onOpenChange={() => { }}>
                <DialogContent className="sm:max-w-lg bg-white text-slate-900 border-slate-200" onInteractOutside={(e) => e.preventDefault()}>
                    <DialogHeader>
                        <DialogTitle className="text-center text-primary uppercase tracking-widest text-sm font-bold border-b pb-4 mb-4">
                            QUESTION
                        </DialogTitle>
                        <div className="bg-slate-50 p-6 rounded-xl border border-slate-200 min-h-[100px] flex items-center justify-center">
                            <Typography variant="h4" className="text-center font-medium leading-relaxed">
                                {activeQuestion?.question || "Loading..."}
                            </Typography>
                        </div>
                    </DialogHeader>
                    <div className="grid gap-3 py-4">
                        {(activeQuestion?.options || []).map((opt, idx) => {
                            // Logic for coloring feedback
                            let btnClass = "justify-start text-left h-auto py-3 px-4 border-slate-200 hover:bg-slate-50";
                            if (answerFeedback) {
                                if (idx === correctAnswerIndex) btnClass = "justify-start text-left h-auto py-3 px-4 bg-green-100 border-green-500 text-green-900 hover:bg-green-100";
                                else if (idx === selectedAnswer && answerFeedback === 'incorrect') btnClass = "justify-start text-left h-auto py-3 px-4 bg-red-100 border-red-500 text-red-900 hover:bg-red-100";
                            } else if (idx === selectedAnswer) {
                                btnClass = "justify-start text-left h-auto py-3 px-4 border-primary bg-blue-50 text-primary";
                            }
                            return (
                                <Button
                                    key={idx}
                                    variant="outline"
                                    className={btnClass}
                                    onClick={() => !answerFeedback && setSelectedAnswer(idx)}
                                    disabled={!!answerFeedback || isCheckingAnswer}
                                >
                                    <span className="font-bold mr-2">{String.fromCharCode(65 + idx)}.</span>
                                    {String(opt)}
                                </Button>
                            )
                        })}
                    </div>
                    <DialogFooter className="mt-2 sm:justify-center">
                        {!answerFeedback ? (
                            <Button
                                onClick={handleSubmitAnswer}
                                disabled={selectedAnswer === null || isCheckingAnswer}
                                className="w-full py-6 text-lg font-bold"
                            >
                                {isCheckingAnswer ? <Loader2 className="animate-spin" /> : "ANSWER"}
                            </Button>
                        ) : (
                            <div className={`text-center font-bold text-lg ${answerFeedback === 'correct' ? 'text-green-600' : 'text-red-600'}`}>
                                {answerFeedback === 'correct' ? "CORRECT! +20 Points" : "WRONG!"}
                            </div>
                        )}
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}