'use client';

import { Box, Chip, Paper, Typography } from '@mui/material';
import { LocationOn, SetMeal } from '@mui/icons-material';

const FISH_COLORS = ['#00796b', '#ef6c00', '#7b1fa2'];

export default function AnimatedMekongCatchFlow({ spots, speciesMap, periodLabel }) {
  const canvasHeight = Math.max(460, spots.length * 106 + 70);
  const plottedSpots = spots.map((spot, index) => ({
    spot,
    y: 54 + index * 106,
    x: 500 + Math.sin(index * 1.12) * 130,
    mobileX: 150 + Math.sin(index * 1.12) * 35,
  }));
  const riverPoints = [
    { x: 500, y: -30 },
    ...plottedSpots.map(({ x, y }) => ({ x, y })),
    { x: 500, y: canvasHeight + 30 },
  ];
  const riverPath = riverPoints.slice(1).reduce((path, point, index) => {
    const previous = riverPoints[index];
    const deltaY = point.y - previous.y;
    return `${path} C ${previous.x} ${previous.y + deltaY * 0.45}, ${point.x} ${point.y - deltaY * 0.45}, ${point.x} ${point.y}`;
  }, `M ${riverPoints[0].x} ${riverPoints[0].y}`);
  const mobileRiverPoints = [
    { x: 150, y: -30 },
    ...plottedSpots.map(({ mobileX, y }) => ({ x: mobileX, y })),
    { x: 150, y: canvasHeight + 30 },
  ];
  const mobileRiverPath = mobileRiverPoints.slice(1).reduce((path, point, index) => {
    const previous = mobileRiverPoints[index];
    const deltaY = point.y - previous.y;
    return `${path} C ${previous.x} ${previous.y + deltaY * 0.45}, ${point.x} ${point.y - deltaY * 0.45}, ${point.x} ${point.y}`;
  }, `M ${mobileRiverPoints[0].x} ${mobileRiverPoints[0].y}`);

  if (spots.length === 0) {
    return (
      <Box sx={{ py: 5, textAlign: 'center' }}>
        <Typography color="text.secondary">ไม่พบข้อมูลจุดจับปลาใน{periodLabel}</Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ overflowX: 'auto', pb: 1 }}>
      <Box
        sx={{
          position: 'relative',
          minWidth: 0,
          height: canvasHeight,
          borderRadius: 3,
          overflow: 'hidden',
          bgcolor: '#f5fbf8',
          backgroundImage: 'linear-gradient(135deg, rgba(46,125,50,0.06), rgba(2,136,209,0.08))',
          '@keyframes fishSwim': {
            '0%': { transform: 'translateX(-22px) scaleX(1)', opacity: 0.65 },
            '48%': { transform: 'translateX(22px) scaleX(1)', opacity: 1 },
            '52%': { transform: 'translateX(22px) scaleX(-1)', opacity: 1 },
            '100%': { transform: 'translateX(-22px) scaleX(-1)', opacity: 0.65 },
          },
          '@media (prefers-reduced-motion: reduce)': {
            '& .swimming-fish': { animation: 'none' },
          },
        }}
      >
        <Box
          component="svg"
          viewBox={`0 0 1000 ${canvasHeight}`}
          preserveAspectRatio="none"
          sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: { xs: 'none', sm: 'block' } }}
          aria-hidden="true"
        >
          <path
            d={riverPath}
            fill="none"
            stroke="#90caf9"
            strokeWidth="120"
            strokeLinecap="round"
            opacity="0.48"
          />
          <path
            d={riverPath}
            fill="none"
            stroke="#29b6f6"
            strokeWidth="74"
            strokeLinecap="round"
            opacity="0.72"
          />
          <path
            d={riverPath}
            fill="none"
            stroke="rgba(255,255,255,0.7)"
            strokeWidth="3"
            strokeDasharray="12 14"
          />
        </Box>

        <Box
          component="svg"
          viewBox={`0 0 1000 ${canvasHeight}`}
          preserveAspectRatio="none"
          sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: { xs: 'block', sm: 'none' } }}
          aria-hidden="true"
        >
          <path d={mobileRiverPath} fill="none" stroke="#90caf9" strokeWidth="210" strokeLinecap="round" opacity="0.48" />
          <path d={mobileRiverPath} fill="none" stroke="#29b6f6" strokeWidth="135" strokeLinecap="round" opacity="0.72" />
          <path d={mobileRiverPath} fill="none" stroke="rgba(255,255,255,0.7)" strokeWidth="5" strokeDasharray="12 14" />
        </Box>

        {plottedSpots.map(({ spot, x, mobileX, y }, index) => {
          const riverX = x / 10;
          const mobileRiverX = mobileX / 10;
          const placeCardRight = index % 2 === 0;
          const fish = speciesMap[spot.id] || [];
          return (
            <Box key={spot.id}>
              <Box
                sx={{
                  position: 'absolute',
                  top: y,
                  left: { xs: `${mobileRiverX}%`, sm: `${riverX}%` },
                  transform: 'translate(-50%, -50%)',
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  bgcolor: 'success.main',
                  color: 'common.white',
                  border: '3px solid white',
                  boxShadow: 3,
                  display: 'grid',
                  placeItems: 'center',
                  zIndex: 3,
                }}
                title={spot.spotName}
              >
                <LocationOn sx={{ fontSize: 20 }} />
              </Box>

              {fish.map((item, fishIndex) => (
                <Box
                  className="swimming-fish"
                  key={item.name}
                  title={`${item.name}: ${item.count.toLocaleString()} ตัว`}
                  sx={{
                    position: 'absolute',
                    zIndex: 2,
                    top: y - 25 + fishIndex * 21,
                    left: {
                      xs: `calc(${mobileRiverX}% - ${fishIndex % 2 === 0 ? 12 : 2}px)`,
                      sm: `calc(${riverX}% - ${fishIndex % 2 === 0 ? 12 : 2}px)`,
                    },
                    color: FISH_COLORS[fishIndex],
                    animation: `fishSwim ${3.2 + fishIndex * 0.65}s ease-in-out infinite`,
                    animationDelay: `${index * -0.31 - fishIndex * 0.5}s`,
                    transformOrigin: 'center',
                  }}
                >
                  <SetMeal sx={{ fontSize: 19 }} />
                </Box>
              ))}

              <Paper
                variant="outlined"
                sx={{
                  position: 'absolute',
                  top: y,
                  transform: 'translateY(-50%)',
                  left: {
                    xs: 108,
                    sm: placeCardRight ? `calc(${riverX}% + 66px)` : 'auto',
                  },
                  right: {
                    xs: 12,
                    sm: placeCardRight ? 'auto' : `calc(${100 - riverX}% + 66px)`,
                  },
                  width: { xs: 'auto', sm: 238 },
                  px: 1.5,
                  py: 1,
                  bgcolor: 'rgba(255,255,255,0.94)',
                  boxShadow: 1,
                }}
              >
                <Typography variant="subtitle2" fontWeight={700} noWrap>{spot.spotName}</Typography>
                <Box display="flex" flexWrap="wrap" gap={0.5} mt={0.5}>
                  {fish.map((item, fishIndex) => (
                    <Chip
                      key={item.name}
                      icon={<SetMeal sx={{ color: `${FISH_COLORS[fishIndex]} !important` }} />}
                      label={`${item.name} ${item.count.toLocaleString()} ตัว`}
                      size="small"
                      variant={fishIndex === 0 ? 'filled' : 'outlined'}
                      color={fishIndex === 0 ? 'success' : 'default'}
                    />
                  ))}
                </Box>
              </Paper>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
