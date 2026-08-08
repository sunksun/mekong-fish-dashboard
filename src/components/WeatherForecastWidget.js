'use client';

import { useState, useEffect } from 'react';
import { Box, Typography, Skeleton, alpha } from '@mui/material';
import { WaterDrop } from '@mui/icons-material';

// Shared weather card for the landing hero. Self-contained: fetches its own data
// from the public /api/weather/forecast proxy (rate-limited + Firestore-cached
// server-side). Purely presentational — shows provider values as-is, no derived
// modeling (ENSO guardrail). Degrades quietly on any failure so it never breaks
// the page.
//
// variant:
//   'temp' — general 3-day outlook (temp + condition), for the weather card
//   'rain' — rain focus (precip % + mm) over more days, for the rain card
export default function WeatherForecastWidget({
  lat,
  lng,
  days = 3,
  variant = 'temp',
  title,
}) {
  const [state, setState] = useState({ status: 'loading', daily: [] });

  useEffect(() => {
    if (lat == null || lng == null) {
      setState({ status: 'unavailable', daily: [] });
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    (async () => {
      try {
        const res = await fetch(
          `/api/weather/forecast?lat=${lat}&lng=${lng}&days=${days}`,
          { signal: controller.signal }
        );
        const data = await res.json();
        if (cancelled) return;
        if (data.success && Array.isArray(data.daily) && data.daily.length > 0) {
          setState({ status: 'ready', daily: data.daily });
        } else {
          setState({ status: 'unavailable', daily: [] });
        }
      } catch {
        if (!cancelled) setState({ status: 'unavailable', daily: [] });
      } finally {
        clearTimeout(timer);
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [lat, lng, days]);

  const cardSx = {
    bgcolor: alpha('#000000', 0.45),
    backdropFilter: 'blur(8px)',
    borderRadius: 2,
    border: `1px solid ${alpha('#ffffff', 0.2)}`,
    p: 1.5,
  };
  const labelSx = {
    color: alpha('#ffffff', 0.7),
    display: 'block',
    mb: 1,
    fontWeight: 600,
    letterSpacing: 0.5,
  };

  const heading =
    title || (variant === 'rain' ? 'พยากรณ์ฝน' : 'พยากรณ์อากาศ');

  if (state.status === 'loading') {
    return (
      <Box sx={cardSx}>
        <Typography variant="caption" sx={labelSx}>{heading}</Typography>
        {[0, 1, 2].map((i) => (
          <Skeleton
            key={i}
            variant="rectangular"
            height={22}
            sx={{ mb: 0.6, borderRadius: 1, bgcolor: alpha('#ffffff', 0.1) }}
          />
        ))}
      </Box>
    );
  }

  if (state.status === 'unavailable') {
    return (
      <Box sx={cardSx}>
        <Typography variant="caption" sx={labelSx}>{heading}</Typography>
        <Typography variant="caption" sx={{ color: alpha('#ffffff', 0.5), fontSize: '0.7rem' }}>
          ไม่สามารถโหลดข้อมูลพยากรณ์
        </Typography>
      </Box>
    );
  }

  // th-TH short weekday for the date label (e.g. "ศ. 8 ส.ค.")
  const fmtDay = (iso) => {
    if (!iso) return '-';
    // Build at local noon to avoid TZ date-shift.
    const d = new Date(`${iso}T12:00:00`);
    if (isNaN(d.getTime())) return '-';
    return d.toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short' });
  };
  const iconUrl = (base) => (base ? `${base}.svg` : null);

  return (
    <Box sx={cardSx}>
      <Typography variant="caption" sx={labelSx}>{heading}</Typography>
      {state.daily.map((d, i) => (
        <Box
          key={d.date || i}
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            py: 0.5,
            borderTop: i === 0 ? 'none' : `1px solid ${alpha('#ffffff', 0.08)}`,
          }}
        >
          {/* date + condition icon */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
            {iconUrl(d.iconBaseUri) && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={iconUrl(d.iconBaseUri)}
                alt={d.condition || ''}
                width={24}
                height={24}
                style={{ flexShrink: 0 }}
              />
            )}
            <Typography
              variant="caption"
              sx={{ color: 'white', fontSize: '0.75rem', whiteSpace: 'nowrap' }}
            >
              {fmtDay(d.date)}
            </Typography>
          </Box>

          {/* metrics — differ by variant */}
          {variant === 'rain' ? (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
                <WaterDrop sx={{ fontSize: 14, color: '#4fc3f7' }} />
                <Typography variant="caption" sx={{ color: '#4fc3f7', fontWeight: 700, fontSize: '0.75rem' }}>
                  {d.precipitationProbability != null ? `${d.precipitationProbability}%` : '-'}
                </Typography>
              </Box>
              <Typography variant="caption" sx={{ color: alpha('#ffffff', 0.75), fontSize: '0.7rem' }}>
                {d.precipitationMm != null ? `${d.precipitationMm} มม.` : '-'}
              </Typography>
            </Box>
          ) : (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography variant="caption" sx={{ color: '#ffd54f', fontWeight: 700, fontSize: '0.78rem' }}>
                {d.tempMax != null ? `${Math.round(d.tempMax)}°` : '-'}
                <span style={{ color: alpha('#ffffff', 0.55), fontWeight: 400 }}>
                  {d.tempMin != null ? ` / ${Math.round(d.tempMin)}°` : ''}
                </span>
              </Typography>
              {d.precipitationProbability != null && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
                  <WaterDrop sx={{ fontSize: 13, color: '#4fc3f7' }} />
                  <Typography variant="caption" sx={{ color: '#4fc3f7', fontSize: '0.7rem' }}>
                    {d.precipitationProbability}%
                  </Typography>
                </Box>
              )}
            </Box>
          )}
        </Box>
      ))}
    </Box>
  );
}
