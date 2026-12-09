import React, { useState } from 'react';
import { getMatchHistory, clearMatchHistory, MatchRecord } from '../game/economy/matchHistory';

interface MatchHistoryModalProps {
    onClose: () => void;
}

export const MatchHistoryModal: React.FC<MatchHistoryModalProps> = ({ onClose }) => {
    const [records, setRecords] = useState<MatchRecord[]>(() => getMatchHistory());
    const [expandedId, setExpandedId] = useState<string | null>(null);

    const total = records.length;
    const wins = records.filter((r) => r.result === 'WIN').length;
    const winRate = total > 0 ? Math.round((wins / total) * 100) : 0;

    const handleClear = () => {
        clearMatchHistory();
        setRecords([]);
    };

    return (
        <div
            onClick={onClose}
            style={{
                position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.85)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '16px'
            }}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                style={{
                    width: '100%', maxWidth: '580px', maxHeight: '82vh', overflowY: 'auto',
                    background: '#0f172a', border: '2px solid #38bdf8', padding: '16px', color: '#f8fafc'
                }}
            >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <span style={{ color: '#38bdf8', fontWeight: 'bold', fontSize: '15px' }}>[ 個人戰績歷史回顧 ]</span>
                    <div style={{ display: 'flex', gap: '8px' }}>
                        {total > 0 && (
                            <button onClick={handleClear} style={{ padding: '4px 10px', background: '#7f1d1d', color: '#fecaca', border: '1px solid #ef4444', cursor: 'pointer', fontSize: '12px' }}>
                                清空紀錄
                            </button>
                        )}
                        <button
                            onClick={onClose}
                            style={{
                                padding: '4px 12px',
                                background: '#1e293b',
                                color: '#38bdf8',
                                border: '1px solid #38bdf8',
                                fontFamily: 'inherit',
                                fontWeight: 'bold',
                                cursor: 'pointer',
                            }}
                        >
                            [ 關閉 ]
                        </button>                    </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', marginBottom: '14px', padding: '10px', background: '#1e293b', border: '1px solid #334155', textAlign: 'center', fontSize: '12px' }}>
                    <div>總對戰場次：<strong style={{ color: '#fbbf24' }}>{total}</strong></div>
                    <div>總勝場數：<strong style={{ color: '#4ade80' }}>{wins}</strong></div>
                    <div>整體勝率：<strong style={{ color: '#38bdf8' }}>{winRate}%</strong></div>
                </div>

                {total === 0 ? (
                    <div style={{ color: '#94a3b8', fontSize: '12px', textAlign: 'center', padding: '24px 0' }}>
                        尚無對戰紀錄，完成一場戰術對決後將自動記錄於此。
                    </div>
                ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {records.map((rec) => {
                            const isExpanded = expandedId === rec.id;
                            const badgeColor = rec.result === 'WIN' ? '#4ade80' : rec.result === 'LOSS' ? '#f87171' : '#fbbf24';
                            const badgeText = rec.result === 'WIN' ? '勝利' : rec.result === 'LOSS' ? '戰敗' : '平手';
                            return (
                                <div
                                    key={rec.id}
                                    onClick={() => setExpandedId(isExpanded ? null : rec.id)}
                                    style={{ padding: '10px', background: '#1e293b', border: '1px solid #334155', cursor: 'pointer', fontSize: '12px' }}
                                >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <span>
                                            <strong style={{ color: badgeColor, marginRight: '8px' }}>[{badgeText}]</strong>
                                            血量 {rec.playerHp} : {rec.enemyHp}（共 {rec.rounds} 回合）
                                        </span>
                                        <span style={{ color: '#94a3b8', fontSize: '11px' }}>{rec.playedAt}</span>
                                    </div>
                                    {isExpanded && (
                                        <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px dashed #475569', color: '#cbd5e1', lineHeight: 1.6 }}>
                                            使用牌組：{rec.deckNames.join('、')}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
};