'use client';

import { useEffect, useRef } from 'react';
import { Box, Paper, Typography } from '@mui/material';
import { LocationOn, SetMeal } from '@mui/icons-material';

const FISH_COLORS = ['#00796b', '#ef6c00', '#7b1fa2'];

function buildRiverPath(points) {
  return points.slice(1).reduce((path, point, index) => {
    const previous = points[index];
    const deltaX = point.x - previous.x;
    return `${path} C ${previous.x + deltaX * 0.45} ${previous.y}, ${point.x - deltaX * 0.45} ${point.y}, ${point.x} ${point.y}`;
  }, `M ${points[0].x} ${points[0].y}`);
}

export default function AnimatedMekongCatchFlow({ spots, speciesMap, periodLabel }) {
  const scrollContainerRef = useRef(null);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (container) container.scrollLeft = container.scrollWidth;
  }, [spots, periodLabel]);

  if (spots.length === 0) {
    return (
      <Box sx={{ py: 5, textAlign: 'center' }}>
        <Typography color="text.secondary">ไม่พบข้อมูลจุดจับปลาใน{periodLabel}</Typography>
      </Box>
    );
  }

  const canvasHeight = 410;
  const canvasWidth = Math.max(960, spots.length * 190 + 100);
  const firstX = 90;
  const lastX = canvasWidth - 90;
  const stepX = spots.length > 1 ? (lastX - firstX) / (spots.length - 1) : 0;
  const plottedSpots = spots.map((spot, index) => ({
    spot,
    x: lastX - index * stepX,
    y: 205 + Math.sin(index * 1.12) * 54,
  }));
  const riverPath = buildRiverPath([
    { x: canvasWidth + 40, y: 205 },
    ...plottedSpots.map(({ x, y }) => ({ x, y })),
    { x: -40, y: 205 },
  ]);

  return (
    <Box
      ref={scrollContainerRef}
      sx={{
        overflowX: 'auto',
        overflowY: 'hidden',
        pb: 1,
        scrollbarWidth: 'thin',
        WebkitOverflowScrolling: 'touch',
      }}
      aria-label={`ลำดับจุดจับปลาจากขวาไปซ้าย ${periodLabel}`}
    >
      <Box
        sx={{
          position: 'relative',
          width: canvasWidth,
          height: canvasHeight,
          borderRadius: 3,
          overflow: 'hidden',
          bgcolor: '#f5fbf8',
          backgroundImage: 'linear-gradient(180deg, rgba(46,125,50,0.08), rgba(2,136,209,0.05), rgba(46,125,50,0.08))',
          '@keyframes fishSwimHorizontal': {
            '0%': { transform: 'translateX(-24px) scaleX(1)', opacity: 0.65 },
            '48%': { transform: 'translateX(24px) scaleX(1)', opacity: 1 },
            '52%': { transform: 'translateX(24px) scaleX(-1)', opacity: 1 },
            '100%': { transform: 'translateX(-24px) scaleX(-1)', opacity: 0.65 },
          },
          '@media (prefers-reduced-motion: reduce)': {
            '& .swimming-fish': { animation: 'none' },
          },
        }}
      >
        <Box
          component="svg"
          viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
          preserveAspectRatio="none"
          sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
          aria-hidden="true"
        >
          <path d={riverPath} fill="none" stroke="#90caf9" strokeWidth="100" strokeLinecap="round" opacity="0.5" />
          <path d={riverPath} fill="none" stroke="#29b6f6" strokeWidth="64" strokeLinecap="round" opacity="0.75" />
          <path d={riverPath} fill="none" stroke="rgba(255,255,255,0.8)" strokeWidth="3" strokeDasharray="14 16" />
        </Box>

        {plottedSpots.map(({ spot, x, y }, index) => {
          const fish = speciesMap[spot.id] || [];
          const cardAbove = index % 2 === 0;
          return (
            <Box key={spot.id}>
              <Box
                title={spot.spotName}
                sx={{
                  position: 'absolute',
                  top: y,
                  left: x,
                  transform: 'translate(-50%, -50%)',
                  width: 30,
                  height: 30,
                  borderRadius: '50%',
                  bgcolor: 'success.main',
                  color: 'common.white',
                  border: '2px solid white',
                  boxShadow: 2,
                  display: 'grid',
                  placeItems: 'center',
                  zIndex: 3,
                }}
              >
                <LocationOn sx={{ fontSize: 17 }} />
              </Box>

              {fish.map((item, fishIndex) => (
                <Box
                  className="swimming-fish"
                  key={item.name}
                  title={`${item.displayName || item.name}: ${item.count.toLocaleString()} ตัว`}
                  sx={{
                    position: 'absolute',
                    zIndex: 2,
                    top: y - 25 + fishIndex * 22,
                    left: x - 8,
                    color: FISH_COLORS[fishIndex],
                    animation: `fishSwimHorizontal ${3.1 + fishIndex * 0.6}s ease-in-out infinite`,
                    animationDelay: `${index * -0.27 - fishIndex * 0.48}s`,
                    transformOrigin: 'center',
                  }}
                >
                  <SetMeal sx={{ fontSize: 18 }} />
                </Box>
              ))}

              <Paper
                variant="outlined"
                sx={{
                  position: 'absolute',
                  left: x,
                  top: cardAbove ? y - 62 : y + 62,
                  transform: cardAbove ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
                  width: 156,
                  px: 1,
                  py: 0.75,
                  bgcolor: 'rgba(255,255,255,0.95)',
                  boxShadow: 1,
                }}
              >
                <Typography variant="caption" fontWeight={700} display="block" noWrap title={spot.spotName}>
                  {index + 1}. {spot.spotName}
                </Typography>
                {fish.length > 0 ? (
                  <Box display="flex" flexDirection="column" gap={0.2} mt={0.35}>
                    {fish.map((item, fishIndex) => (
                      <Box key={item.name} display="flex" alignItems="center" gap={0.4} minWidth={0}>
                        <SetMeal sx={{ fontSize: 13, color: FISH_COLORS[fishIndex], flexShrink: 0 }} />
                        <Typography variant="caption" noWrap title={item.displayName || item.name} sx={{ flex: 1, minWidth: 0 }}>
                          {item.name}
                        </Typography>
                        <Typography variant="caption" fontWeight={600} sx={{ flexShrink: 0 }}>
                          {item.count.toLocaleString()}
                        </Typography>
                      </Box>
                    ))}
                  </Box>
                ) : (
                  <Typography variant="caption" color="text.secondary" display="block" mt={0.35}>
                    ไม่มีข้อมูลในเดือนนี้
                  </Typography>
                )}
              </Paper>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
