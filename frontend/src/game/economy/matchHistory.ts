export interface MatchRecord {
    id: string;
    playedAt: string;
    mode: 'STANDARD' | 'TOWER';
    result: 'WIN' | 'LOSS' | 'DRAW';
    playerHp: number;
    enemyHp: number;
    rounds: number;
    deckNames: string[];
}

const HISTORY_KEY = 'parity_match_history_v1';

export function getMatchHistory(): MatchRecord[] {
    try {
        const raw = localStorage.getItem(HISTORY_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch {
        return [];
    }
}

export function saveMatchRecord(record: MatchRecord): void {
    const list = getMatchHistory();
    if (list.some(r => r.id === record.id)) return; // 避免重複寫入同一場
    const updated = [record, ...list].slice(0, 30);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
}

export function clearMatchHistory(): void {
    localStorage.removeItem(HISTORY_KEY);
}