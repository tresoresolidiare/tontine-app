"use client";

import React from "react";

export type RouletteParticipant = { id: string; name: string };

type Props = {
  participants: RouletteParticipant[];
  rotationDeg?: number;
  winnerId?: string | null;
  spinning?: boolean;
  size?: number;
  label?: string;
};

const COLORS = ["#174A7E", "#D9A441", "#287C70", "#A94F59", "#5969A8", "#8A633D", "#397B9B", "#76609B", "#4F7854", "#B46E3B"];
const cx = 250;
const cy = 250;
const radius = 232;

function point(angle: number, r: number) {
  const radians = (angle * Math.PI) / 180;
  return { x: cx + Math.cos(radians) * r, y: cy + Math.sin(radians) * r };
}

function sectorPath(start: number, end: number) {
  const a = point(start, radius);
  const b = point(end, radius);
  const large = end - start > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${a.x} ${a.y} A ${radius} ${radius} 0 ${large} 1 ${b.x} ${b.y} Z`;
}

function shortName(value: string, limit: number) {
  const clean = value.trim() || "Membre";
  return clean.length > limit ? `${clean.slice(0, Math.max(3, limit - 1))}…` : clean;
}

export default function RouletteWheel({ participants, rotationDeg = 0, winnerId, spinning = false, size = 420, label = "Roulette des membres" }: Props) {
  const items = participants.length ? participants : [{ id: "waiting", name: "En attente" }];
  const step = 360 / items.length;
  const winnerIndex = winnerId ? items.findIndex((item) => item.id === winnerId) : -1;

  return (
    <div className="roulette-stage" style={{ width: `min(100%, ${size}px)` }}>
      <svg className="roulette-svg" viewBox="0 0 500 500" role="img" aria-label={label}>
        <defs>
          <filter id="roulette-shadow" x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="0" dy="8" stdDeviation="9" floodColor="#0b1728" floodOpacity=".28" />
          </filter>
          <linearGradient id="roulette-rim" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#F8FAFC" />
            <stop offset=".48" stopColor="#AAB6C5" />
            <stop offset="1" stopColor="#FFFFFF" />
          </linearGradient>
        </defs>
        <circle cx={cx} cy={cy} r="246" fill="url(#roulette-rim)" filter="url(#roulette-shadow)" />
        <g transform={`rotate(${rotationDeg} ${cx} ${cy})`}>
          {items.map((item, index) => {
            const start = -90 + index * step;
            const end = start + step;
            const middle = items.length === 1 ? -90 : start + step / 2;
            const labelPoint = point(middle, items.length <= 4 ? 151 : items.length <= 8 ? 160 : 169);
            const flip = middle > 90 && middle < 270;
            const textRotation = items.length === 1 ? 0 : middle + 90 + (flip ? 180 : 0);
            const highlighted = item.id === winnerId;
            const fontSize = items.length > 12 ? 10 : items.length > 8 ? 12 : 14;
            const nameLimit = items.length > 18 ? 8 : items.length > 12 ? 11 : items.length > 8 ? 14 : 19;
            return (
              <g key={item.id}>
                {items.length === 1 ? <circle cx={cx} cy={cy} r={radius} fill={COLORS[0]} stroke="#FFFFFF" strokeWidth="2.4" /> : <path d={sectorPath(start, end)} fill={index < COLORS.length ? COLORS[index] : `hsl(${(index * 137.508) % 360} 58% 42%)`} stroke="#FFFFFF" strokeWidth="2.4" />}
                {highlighted && (items.length === 1 ? <circle cx={cx} cy={cy} r={radius - 4} fill="none" stroke="#FFF4C2" strokeWidth="9" /> : <path d={sectorPath(start + 1, end - 1)} fill="none" stroke="#FFF4C2" strokeWidth="9" />)}
                <text x={labelPoint.x} y={labelPoint.y} transform={`rotate(${textRotation} ${labelPoint.x} ${labelPoint.y})`} textAnchor="middle" dominantBaseline="middle" fill="#FFFFFF" fontSize={fontSize} fontWeight="700" stroke="rgba(0,0,0,.22)" strokeWidth=".7" paintOrder="stroke">
                  {shortName(item.name, nameLimit)}
                </text>
              </g>
            );
          })}
        </g>
        <path d="M 250 16 L 226 59 Q 250 48 274 59 Z" fill="#B42332" stroke="#FFFFFF" strokeWidth="5" strokeLinejoin="round" />
        <circle cx={cx} cy={cy} r="39" fill="#F8FAFC" stroke="#26364A" strokeWidth="8" />
        <circle cx={cx} cy={cy} r="12" fill="#26364A" />
      </svg>
      <div className="roulette-stage-caption" aria-live="polite">
        {spinning ? "Tirage en cours" : winnerIndex >= 0 ? `Gagnant sous le pointeur : ${items[winnerIndex].name}` : `${participants.length} participant(s)`}
      </div>
    </div>
  );
}
