import { useEffect, useState } from 'react';

interface CountdownTimerProps {
  year: number;
  timezone: string;
}

interface TimeRemaining {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  isChristmasOrPast: boolean;
}

function getZoneTimeParts(timezone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone || 'Europe/Bucharest',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hour12: false,
  }).formatToParts(new Date());

  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = Number(p.value);
    }
  }
  return {
    year: map.year || 2026,
    month: map.month || 12,
    day: map.day || 1,
    hour: (map.hour || 0) % 24,
    minute: map.minute || 0,
    second: map.second || 0,
  };
}

function computeCountdown(targetYear: number, timezone: string): TimeRemaining {
  const nowParts = getZoneTimeParts(timezone);
  const nowPseudoUtc = Date.UTC(
    nowParts.year,
    nowParts.month - 1,
    nowParts.day,
    nowParts.hour,
    nowParts.minute,
    nowParts.second
  );
  const christmasPseudoUtc = Date.UTC(targetYear, 11, 25, 0, 0, 0);
  const diffMs = christmasPseudoUtc - nowPseudoUtc;

  if (diffMs <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, isChristmasOrPast: true };
  }

  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return { days, hours, minutes, seconds, isChristmasOrPast: false };
}

export function CountdownTimer({ year, timezone }: CountdownTimerProps) {
  const [remaining, setRemaining] = useState<TimeRemaining>(() =>
    computeCountdown(year, timezone)
  );

  useEffect(() => {
    setRemaining(computeCountdown(year, timezone));
    const timer = window.setInterval(() => {
      setRemaining(computeCountdown(year, timezone));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [year, timezone]);

  if (remaining.isChristmasOrPast) {
    return (
      <div className="inline-flex items-center gap-3 py-3 px-5 rounded-2xl bg-white border border-[#E8DED0] text-[#51483F]">
        <span className="font-handwritten text-2xl text-[#A98B68]">Merry Christmas</span>
        <span className="text-xs text-[#7B7065]">· {year}</span>
      </div>
    );
  }

  const units = [
    { label: 'Days', value: remaining.days },
    { label: 'Hours', value: remaining.hours },
    { label: 'Minutes', value: remaining.minutes },
    { label: 'Seconds', value: remaining.seconds },
  ];

  return (
    <div aria-label="Countdown to Christmas">
      <p className="text-xs tracking-wide text-[#7B7065] mb-2.5">
        Countdown to Christmas Day · {timezone.replace('_', ' ')}
      </p>
      <div className="grid grid-cols-4 gap-2.5 sm:gap-3 max-w-sm">
        {units.map((u) => (
          <div
            key={u.label}
            className="bg-white border border-[#E8DED0] rounded-xl py-2.5 px-2 text-center shadow-[0_2px_10px_-6px_rgba(81,72,63,0.12)]"
          >
            <div className="font-serif-display text-2xl sm:text-3xl font-medium text-[#51483F] tabular-nums leading-none">
              {String(u.value).padStart(2, '0')}
            </div>
            <div className="mt-1 text-[11px] text-[#7B7065]">{u.label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
