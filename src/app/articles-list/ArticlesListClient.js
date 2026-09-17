'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  Box,
  Container,
  Typography,
  Card,
  CardContent,
  CardMedia,
  Chip,
  Button,
  CircularProgress,
  TextField,
  InputAdornment,
  MenuItem,
  Select,
  FormControl
} from '@mui/material';
import { ArrowBack, ArrowForward, Search } from '@mui/icons-material';
import Link from 'next/link';
import { formatThaiDate } from '@/lib/dateUtils';
import { db } from '@/lib/firebase';
import { collection, getDocs, query, orderBy } from 'firebase/firestore';

const DEFAULT_IMAGE = 'https://images.unsplash.com/photo-1544551763-46a013bb70d5?w=400&h=250&fit=crop';

const ARTICLE_CATEGORIES = [
  'ประเพณี',
  'วัฒนธรรม',
  'แหล่งเรียนรู้',
  'ประวัติศาสตร์',
  'ภูมิปัญญาท้องถิ่น',
  'สิ่งแวดล้อม',
  'การประมง',
  'อื่นๆ'
];

export default function ArticlesListClient({ initialItems = [] }) {
  const router = useRouter();
  const [articles, setArticles] = useState(initialItems);
  const [loading, setLoading] = useState(initialItems.length === 0);
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  useEffect(() => {
    // ข้อมูลชุดแรกมาจากเซิร์ฟเวอร์แล้ว (ดีต่อ SEO) จึงไม่ต้องยิงซ้ำฝั่ง client
    if (initialItems.length > 0) return;
    const fetchArticles = async () => {
      try {
        const q = query(collection(db, 'knowledgeArticles'), orderBy('createdAt', 'desc'));
        const snapshot = await getDocs(q);
        const data = [];
        snapshot.forEach(doc => data.push({ id: doc.id, ...doc.data() }));
        setArticles(data);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    fetchArticles();
  }, [initialItems.length]);

  const filtered = articles.filter(item => {
    const term = searchTerm.toLowerCase();
    const matchesSearch = !searchTerm ||
      item.title?.toLowerCase().includes(term) ||
      item.summary?.toLowerCase().includes(term) ||
      item.content?.toLowerCase().includes(term);
    const matchesCategory = !categoryFilter || item.category === categoryFilter;
    return matchesSearch && matchesCategory;
  });

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: '#f0f7ff' }}>
      {/* Top bar */}
      <Box sx={{ bgcolor: '#1565c0', py: 2, px: 3 }}>
        <Container maxWidth="lg">
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Button
              startIcon={<ArrowBack />}
              onClick={() => router.push('/landing')}
              sx={{ color: 'white', textTransform: 'none' }}
            >
              กลับหน้าหลัก
            </Button>
            <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.8)', fontSize: '0.8rem' }}>
              บทความความรู้ท้องถิ่นแม่น้ำโขง
            </Typography>
          </Box>
        </Container>
      </Box>

      <Container maxWidth="lg" sx={{ py: { xs: 4, md: 6 } }}>
        {/* Header */}
        <Box textAlign="center" mb={5}>
          <Typography variant="h4" component="h1" fontWeight="bold" gutterBottom>
            บทความความรู้ท้องถิ่นแม่น้ำโขง
          </Typography>
          <Typography variant="body1" color="text.secondary">
            บทความเกี่ยวกับประเพณี วัฒนธรรม และแหล่งเรียนรู้ที่เกี่ยวข้องกับแม่น้ำโขง
          </Typography>
        </Box>

        {/* Filters */}
        <Box sx={{ display: 'flex', gap: 2, mb: 5, flexWrap: 'wrap', justifyContent: 'center' }}>
          <TextField
            size="small"
            placeholder="ค้นหาบทความ..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <Search fontSize="small" />
                </InputAdornment>
              )
            }}
            sx={{ bgcolor: 'white', borderRadius: 2, minWidth: 240 }}
          />
          <FormControl size="small" sx={{ minWidth: 180 }}>
            <Select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              displayEmpty
              sx={{ bgcolor: 'white', borderRadius: 2 }}
            >
              <MenuItem value="">ทุกหมวดหมู่</MenuItem>
              {ARTICLE_CATEGORIES.map(cat => (
                <MenuItem key={cat} value={cat}>{cat}</MenuItem>
              ))}
            </Select>
          </FormControl>
        </Box>

        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}>
            <CircularProgress />
          </Box>
        ) : filtered.length === 0 ? (
          <Box textAlign="center" py={10}>
            <Typography color="text.secondary">ไม่พบบทความ</Typography>
          </Box>
        ) : (
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: '1fr 1fr 1fr' }, gap: 3 }}>
            {filtered.map(item => (
              <Card
                key={item.id}
                sx={{
                  display: 'flex', flexDirection: 'column', height: '100%',
                  transition: 'transform 0.2s, box-shadow 0.2s',
                  '&:hover': { transform: 'translateY(-4px)', boxShadow: 4, cursor: 'pointer' }
                }}
                onClick={() => router.push(`/articles/${item.id}`)}
              >
                <CardMedia
                  component="img"
                  height="180"
                  image={item.image || DEFAULT_IMAGE}
                  alt={item.title}
                  sx={{ objectFit: 'cover' }}
                  onError={(e) => { e.target.src = DEFAULT_IMAGE; }}
                />
                <CardContent sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', p: 2 }}>
                  <Box sx={{ mb: 1.5 }}>
                    <Chip
                      label={item.category || 'อื่นๆ'}
                      size="small"
                      color="primary"
                      sx={{ fontSize: '0.7rem', height: 20 }}
                    />
                  </Box>
                  <Typography variant="subtitle1" fontWeight="bold" gutterBottom sx={{ fontSize: '0.95rem', lineHeight: 1.4 }}>
                    {item.title}
                  </Typography>
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{
                      flexGrow: 1, overflow: 'hidden', textOverflow: 'ellipsis',
                      display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
                      fontSize: '0.85rem'
                    }}
                  >
                    {item.summary}
                  </Typography>
                  {item.authorName && (
                    <Typography variant="caption" color="text.secondary" sx={{ mt: 1, fontSize: '0.75rem' }}>
                      โดย: {item.authorName}
                    </Typography>
                  )}
                  {formatThaiDate(item.createdAt) && (
                    <Typography variant="caption" color="text.secondary" display="block" sx={{ fontSize: '0.75rem' }}>
                      {formatThaiDate(item.createdAt)}
                    </Typography>
                  )}
                  <Box sx={{ mt: 1.5 }}>
                    {/* ใช้ <a href> จริง (component={Link}) เพื่อให้ Googlebot เดินตามลิงก์ไปหน้าบทความได้
                        ปุ่มที่ทำงานด้วย onClick อย่างเดียวจะไม่ถูกมองว่าเป็นลิงก์ภายใน */}
                    <Button
                      component={Link}
                      href={`/articles/${item.id}`}
                      size="small"
                      endIcon={<ArrowForward />}
                      onClick={(e) => e.stopPropagation()}
                      sx={{ textTransform: 'none', fontSize: '0.8rem', p: 0.5 }}
                    >
                      อ่านเพิ่มเติม
                    </Button>
                  </Box>
                </CardContent>
              </Card>
            ))}
          </Box>
        )}
      </Container>
    </Box>
  );
}
