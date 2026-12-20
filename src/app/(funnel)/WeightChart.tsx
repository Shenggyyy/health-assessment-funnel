"use client";

import { useId, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { FullResponse } from "@/shared/schemas/result";
import styles from "./WeightChart.module.css";

type Projection = FullResponse["assessment"]["projection"];

// 只画示意图，不接收预览中的体重、目标或任何预测值。
export function LockedChart() {
  return (
    <svg
      className={styles.locked}
      viewBox="0 0 400 160"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d="M0 25H400M0 75H400M0 125H400" stroke="#90b7ad" strokeDasharray="6 4" />
      <path d="M0 14C72 20 92 76 178 73S301 136 400 136V160H0Z" fill="#c9efe2" />
      <path
        d="M0 14C72 20 92 76 178 73S301 136 400 136"
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
      />
    </svg>
  );
}

function weightTicks(projection: Projection) {
  const weights = projection.map((point) => point.weightKg);
  const min = Math.min(...weights);
  const max = Math.max(...weights);
  if (max === min) return [min];
  // 刻度以半公斤为单位，小幅变化不会产生一组舍入后相同的标签。
  const step = Math.ceil((max - min) / 2) / 2;
  const first = Math.floor(min / step);
  const last = Math.ceil(max / step);
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
}

export function WeightChart({ projection }: { projection: Projection }) {
  const fillId = useId();
  const last = projection.length - 1;
  const [index, setIndex] = useState(last);
  const ticks = weightTicks(projection);
  const top = ticks[ticks.length - 1];
  const y = (weight: number) =>
    ticks.length === 1 ? 50 : ((top - weight) * 100) / (top - ticks[0]);
  const weeks = projection[last].week;
  // 超过 52 周时采样间隔可能不相等，横坐标按实际周次定位。
  const points = projection.map((point) => ({
    ...point,
    x: weeks ? (point.week * 100) / weeks : 50,
    y: y(point.weightKg),
  }));
  const active = points[Math.min(index, last)];
  const line = points.map((point) => `${point.x},${point.y}`).join(" ");
  const divisions = Math.min(3, last);
  const labels = Array.from(
    { length: divisions + 1 },
    (_, i) => points[divisions ? Math.round((i * last) / divisions) : 0],
  );
  const description = `第 ${active.week} 周，${active.date}，${active.weightKg.toFixed(1)} 千克`;

  function pick(event: PointerEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - left) * 100) / width;
    const nearest = points.reduce(
      (best, point, i) => (Math.abs(point.x - x) < Math.abs(points[best].x - x) ? i : best),
      0,
    );
    setIndex(nearest);
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const keys: Record<string, number> = {
      ArrowLeft: index - 1,
      ArrowDown: index - 1,
      ArrowRight: index + 1,
      ArrowUp: index + 1,
      Home: 0,
      End: last,
    };
    if (!Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    setIndex(Math.max(0, Math.min(last, keys[event.key])));
  }

  return (
    <div className={styles.chart}>
      <div
        className={styles.plot}
        {...(last
          ? {
              role: "slider",
              tabIndex: 0,
              "aria-label": "体重预测曲线，使用左右方向键查看各周数据",
              "aria-valuemin": 0,
              "aria-valuemax": weeks,
              "aria-valuenow": active.week,
              "aria-valuetext": description,
              onPointerMove: pick,
              onPointerDown: pick,
              onKeyDown: navigate,
            }
          : { role: "img", "aria-label": description })}
      >
        <svg width="100%" height="100%" overflow="visible" aria-hidden="true">
          <text x="-10" y="-16" textAnchor="end">
            kg
          </text>
          {ticks.map((weight) => (
            <g key={weight}>
              <line
                y1={`${y(weight)}%`}
                y2={`${y(weight)}%`}
                x2="100%"
                stroke="#d1e2dc"
                strokeDasharray="4 4"
              />
              <text x="-10" y={`${y(weight)}%`} dy="4" textAnchor="end">
                {weight}
              </text>
            </g>
          ))}
          {labels.map(({ week, x }) => (
            <text key={week} x={`${x}%`} y="100%" dy="23" textAnchor="middle">
              {week} 周
            </text>
          ))}
          {last > 0 && (
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" overflow="visible">
              <defs>
                <linearGradient id={fillId} x2="0" y2="1">
                  <stop stopColor="#46ba90" stopOpacity=".26" />
                  <stop offset="1" stopColor="#46ba90" stopOpacity=".03" />
                </linearGradient>
              </defs>
              <polygon points={`0,100 ${line} 100,100`} fill={`url(#${fillId})`} />
              <polyline
                points={line}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          )}
          <line
            x1={`${active.x}%`}
            x2={`${active.x}%`}
            y1={`${active.y}%`}
            y2="100%"
            stroke="currentColor"
            strokeDasharray="3 3"
          />
          {points
            .filter((_, i) => i === 0 || i === last)
            .map(({ x, y, week }) => (
              <circle
                key={week}
                cx={`${x}%`}
                cy={`${y}%`}
                r="4"
                fill="white"
                stroke="currentColor"
                strokeWidth="2.5"
              />
            ))}
          <circle
            cx={`${active.x}%`}
            cy={`${active.y}%`}
            r="11"
            fill="currentColor"
            opacity=".15"
          />
          <circle
            cx={`${active.x}%`}
            cy={`${active.y}%`}
            r="6"
            fill="currentColor"
            stroke="white"
            strokeWidth="2"
          />
        </svg>
      </div>
      <div className={styles.reading} aria-hidden="true">
        <span>第 {active.week} 周</span>
        <time dateTime={active.date}>{active.date}</time>
        <strong>{active.weightKg.toFixed(1)} kg</strong>
      </div>
    </div>
  );
}
