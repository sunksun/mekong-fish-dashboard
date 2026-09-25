'use client';

import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  Box,
  Typography,
  Container,
  Card,
  CardContent,
  Button,
  Chip,
  Divider,
  AppBar,
  Toolbar,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Stack,
} from '@mui/material';
import {
  ArrowBack,
  Diversity3,
  Summarize,
  Lightbulb,
  Flag,
  CheckCircleOutline,
  Translate,
  Info,
} from '@mui/icons-material';

// ── ข้อมูลสรุปจากข้อเสนอโครงการวิจัย (NRIIS รหัสโครงการ 4825905) ──

const RESEARCHERS = [
  { name: 'นายนุวัติ พิมพะบุตร', role: 'หัวหน้าโครงการ', share: '35%', faculty: 'วิทยาศาสตร์และเทคโนโลยี' },
  { name: 'นายสังสรรค์ หล้าพันธ์', role: 'ผู้ร่วมวิจัย', share: '25%', faculty: 'วิทยาศาสตร์และเทคโนโลยี' },
  { name: 'นายวีรชน มีฐาน', role: 'ผู้ร่วมวิจัย', share: '10%', faculty: 'วิทยาศาสตร์และเทคโนโลยี' },
  { name: 'นางมัลลิกา หล้าพันธ์', role: 'ผู้ร่วมวิจัย', share: '10%', faculty: 'วิทยาศาสตร์และเทคโนโลยี' },
  { name: 'ว่าที่ ร.ต. นรชัย สอนใส', role: 'ผู้ร่วมวิจัย', share: '10%', faculty: 'วิทยาการจัดการ' },
  { name: 'นายชนาธิป สุธงษา', role: 'ผู้ร่วมวิจัย', share: '10%', faculty: 'วิทยาศาสตร์และเทคโนโลยี' },
];

const OBJECTIVES = [
  'พัฒนาระบบฐานข้อมูล Big Data และเทคโนโลยีสารสนเทศ สำหรับจัดเก็บและวิเคราะห์ข้อมูลความหลากหลายของพันธุ์ปลาในแม่น้ำโขง บริเวณอำเภอเชียงคานถึงปากชม จังหวัดเลย',
  'ประยุกต์ใช้เทคโนโลยีสารสนเทศในการพัฒนาแนวทางส่งเสริมการท่องเที่ยวเชิงนิเวศ ที่เชื่อมโยงกับการอนุรักษ์ความหลากหลายทางชีวภาพของพันธุ์ปลา',
  'พัฒนาระบบติดตามการเปลี่ยนแปลงของประชากรปลาในระยะยาว ด้วยเทคโนโลยีดิจิทัลและการวิเคราะห์ Big Data ร่วมกับการมีส่วนร่วมของชุมชนท้องถิ่น',
  'บูรณาการความรู้ท้องถิ่นกับข้อมูลทางวิทยาศาสตร์ผ่านระบบ Big Data เพื่อสร้างฐานข้อมูลที่น่าเชื่อถือและนำไปใช้ประโยชน์ได้จริง',
  'พัฒนาแนวทางการใช้ Big Data และปัญญาประดิษฐ์ในการสนับสนุนการตัดสินใจด้านการอนุรักษ์และการจัดการทรัพยากรประมงอย่างยั่งยืน',
  'สร้างความตระหนักและส่งเสริมการมีส่วนร่วมของชุมชนท้องถิ่นและนักท่องเที่ยว ในการอนุรักษ์และติดตามความหลากหลายของพันธุ์ปลา ผ่านแอปพลิเคชันมือถือและแพลตฟอร์มออนไลน์',
];

function SectionCard({ icon, title, children }) {
  return (
    <Card variant="outlined" sx={{ mb: 3, borderRadius: 3 }}>
      <CardContent sx={{ p: { xs: 2.5, md: 3.5 } }}>
        <Box display="flex" alignItems="center" gap={1.5} mb={2}>
          <Box
            sx={{
              width: 44,
              height: 44,
              borderRadius: 2,
              bgcolor: 'primary.main',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {icon}
          </Box>
          <Typography variant="h6" fontWeight="bold" sx={{ fontSize: { xs: '1.3rem', md: '1.5rem' } }}>
            {title}
          </Typography>
        </Box>
        {children}
      </CardContent>
    </Card>
  );
}

export default function AboutClient() {
  const router = useRouter();

  return (
    <Box sx={{ bgcolor: 'grey.50', minHeight: '100vh' }}>
      {/* Header */}
      <AppBar position="sticky" elevation={0} sx={{ bgcolor: 'background.paper', borderBottom: '1px solid', borderColor: 'divider' }}>
        <Container maxWidth="lg">
          <Toolbar disableGutters>
            <Button
              startIcon={<ArrowBack />}
              onClick={() => router.push('/')}
              sx={{ color: 'text.secondary' }}
            >
              กลับหน้าแรก
            </Button>
            <Box display="flex" alignItems="center" gap={1} sx={{ ml: 'auto' }}>
              <Info color="primary" />
              <Typography variant="subtitle1" fontWeight="bold" color="text.primary" sx={{ fontSize: { xs: '1.05rem', md: '1.2rem' } }}>
                เกี่ยวกับโครงการ (About)
              </Typography>
            </Box>
          </Toolbar>
        </Container>
      </AppBar>

      {/* Hero */}
      <Box
        sx={{
          background: 'linear-gradient(135deg, #0d47a1 0%, #1976d2 60%, #26a69a 100%)',
          color: '#fff',
          py: { xs: 5, md: 7 },
        }}
      >
        <Container maxWidth="lg">
          <Chip
            label="กรอบงานวิจัย · Research Overview"
            size="small"
            sx={{ mb: 2, bgcolor: 'rgba(255,255,255,0.2)', color: '#fff', fontWeight: 'medium' }}
          />
          <Typography variant="h4" fontWeight="bold" gutterBottom sx={{ lineHeight: 1.35, fontSize: { xs: '1.9rem', md: '2.4rem' } }}>
            การประยุกต์ใช้เทคโนโลยีสารสนเทศและ Big Data เพื่อการบูรณาการ อนุรักษ์
            และจัดการความหลากหลายทางชีวภาพของพันธุ์ปลาในแม่น้ำโขงอย่างยั่งยืน
          </Typography>
          <Typography variant="subtitle1" sx={{ opacity: 0.9, mb: 2, fontSize: { xs: '1.05rem', md: '1.25rem' } }}>
            กรณีศึกษาพื้นที่อำเภอเชียงคานถึงปากชม จังหวัดเลย
          </Typography>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <Chip size="small" label="ฐานข้อมูลดิจิทัล" sx={{ bgcolor: 'rgba(255,255,255,0.15)', color: '#fff' }} />
            <Chip size="small" label="การอนุรักษ์" sx={{ bgcolor: 'rgba(255,255,255,0.15)', color: '#fff' }} />
            <Chip size="small" label="ความหลากหลายของพันธุ์ปลา" sx={{ bgcolor: 'rgba(255,255,255,0.15)', color: '#fff' }} />
            <Chip size="small" label="มหาวิทยาลัยราชภัฏเลย" sx={{ bgcolor: 'rgba(255,255,255,0.15)', color: '#fff' }} />
          </Stack>
        </Container>
      </Box>

      {/* Body */}
      <Container maxWidth="lg" sx={{ py: { xs: 4, md: 5 } }}>
        {/* ชื่อโครงการ */}
        <SectionCard icon={<Translate />} title="ชื่อโครงการ">
          <Typography variant="body2" color="text.secondary" gutterBottom sx={{ fontSize: '1rem' }}>
            ชื่อโครงการ (ภาษาไทย)
          </Typography>
          <Typography variant="body1" fontWeight="medium" paragraph sx={{ fontSize: { xs: '1.1rem', md: '1.2rem' } }}>
            การประยุกต์ใช้เทคโนโลยีสารสนเทศและ Big Data เพื่อการบูรณาการ อนุรักษ์
            และจัดการความหลากหลายทางชีวภาพของพันธุ์ปลาในแม่น้ำโขงอย่างยั่งยืน:
            กรณีศึกษาพื้นที่อำเภอเชียงคานถึงปากชม จังหวัดเลย
          </Typography>
          <Divider sx={{ my: 2 }} />
          <Typography variant="body2" color="text.secondary" gutterBottom sx={{ fontSize: '1rem' }}>
            ชื่อโครงการ (ภาษาอังกฤษ)
          </Typography>
          <Typography variant="body1" fontWeight="medium" sx={{ fontStyle: 'italic', fontSize: { xs: '1.05rem', md: '1.15rem' } }}>
            Application of Information Technology and Big Data for Integrated Conservation
            and Sustainable Management of Fish Biodiversity in the Mekong River:
            A Case Study of Chiang Khan to Pak Chom District, Loei Province
          </Typography>
          <Stack direction="row" spacing={1} sx={{ mt: 2 }} flexWrap="wrap" useFlexGap>
            <Chip size="small" variant="outlined" label="การวิจัยพื้นฐาน (Basic Research)" />
            <Chip size="small" variant="outlined" label="ระยะเวลา 1 ปี" />
            <Chip size="small" variant="outlined" label="งบประมาณ 358,000 บาท" />
          </Stack>
        </SectionCard>

        {/* คณะผู้วิจัย */}
        <SectionCard icon={<Diversity3 />} title="คณะผู้วิจัย">
          <TableContainer component={Paper} variant="outlined" sx={{ borderRadius: 2 }}>
            <Table size="small" sx={{ '& .MuiTableCell-root': { fontSize: '1.05rem', py: 1.25 } }}>
              <TableHead>
                <TableRow sx={{ bgcolor: 'grey.100' }}>
                  <TableCell sx={{ fontWeight: 'bold' }}>ชื่อ - สกุล</TableCell>
                  <TableCell sx={{ fontWeight: 'bold' }}>ตำแหน่ง</TableCell>
                  <TableCell sx={{ fontWeight: 'bold' }}>สังกัด</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {RESEARCHERS.map((r) => (
                  <TableRow key={r.name}>
                    <TableCell>{r.name}</TableCell>
                    <TableCell>
                      <Chip
                        size="small"
                        label={r.role}
                        color={r.role === 'หัวหน้าโครงการ' ? 'primary' : 'default'}
                        variant={r.role === 'หัวหน้าโครงการ' ? 'filled' : 'outlined'}
                      />
                    </TableCell>
                    <TableCell>{r.faculty}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <Typography variant="caption" color="text.secondary" sx={{ mt: 1.5, display: 'block', fontSize: '0.9rem' }}>
            สังกัดมหาวิทยาลัยราชภัฏเลย
          </Typography>
        </SectionCard>

        {/* บทสรุปข้อเสนอโครงการ */}
        <SectionCard icon={<Summarize />} title="บทสรุปข้อเสนอโครงการ">
          <Typography variant="body1" color="text.secondary" paragraph sx={{ lineHeight: 1.9, fontSize: { xs: '1.05rem', md: '1.15rem' } }}>
            โครงการวิจัยนี้มุ่งเน้นการประยุกต์ใช้เทคโนโลยีสารสนเทศและ Big Data
            เพื่อการอนุรักษ์และติดตามความหลากหลายของพันธุ์ปลาในแม่น้ำโขง
            โดยเฉพาะในพื้นที่อำเภอเชียงคานถึงปากชม จังหวัดเลย
            วัตถุประสงค์หลักคือการสร้างเครื่องมือที่มีประสิทธิภาพในการเก็บรวบรวม จัดเก็บ
            และวิเคราะห์ข้อมูลชนิดพันธุ์ปลา โดยใช้วิธีผสมผสานระหว่างการสำรวจภาคสนาม
            การสัมภาษณ์ชาวประมงท้องถิ่น และการใช้เทคโนโลยีดิจิทัล
          </Typography>
          <Typography variant="body1" color="text.secondary" paragraph sx={{ lineHeight: 1.9, fontSize: { xs: '1.05rem', md: '1.15rem' } }}>
            ระบบ Big Data ที่พัฒนาขึ้นจะช่วยวิเคราะห์แนวโน้มการเปลี่ยนแปลงของประชากรปลา
            ระบุชนิดพันธุ์ที่อยู่ในภาวะเสี่ยง และสนับสนุนการตัดสินใจในการกำหนดมาตรการอนุรักษ์
            ผลที่คาดว่าจะได้รับ ได้แก่ (1) ระบบฐานข้อมูล Big Data ที่รวบรวมและวิเคราะห์ข้อมูลพันธุ์ปลา
            (2) แนวทางการอนุรักษ์และจัดการทรัพยากรประมงอย่างยั่งยืน
            (3) แพลตฟอร์มติดตามการเปลี่ยนแปลงของระบบนิเวศในระยะยาว
            และ (4) การมีส่วนร่วมของชุมชนท้องถิ่นในการอนุรักษ์ผ่านการใช้เทคโนโลยีและการแบ่งปันข้อมูล
          </Typography>
        </SectionCard>

        {/* หลักการและเหตุผล */}
        <SectionCard icon={<Lightbulb />} title="หลักการและเหตุผล">
          <Typography variant="body1" color="text.secondary" paragraph sx={{ lineHeight: 1.9, fontSize: { xs: '1.05rem', md: '1.15rem' } }}>
            แม่น้ำโขงเป็นระบบนิเวศน้ำจืดที่มีความสำคัญระดับโลกและมีความหลากหลายทางชีวภาพสูง
            โดยเฉพาะพันธุ์ปลา ซึ่งมีบทบาทสำคัญต่อความมั่นคงทางอาหารและเศรษฐกิจของชุมชนริมฝั่ง
            อย่างไรก็ตาม ในหลายทศวรรษที่ผ่านมา ระบบนิเวศได้รับผลกระทบจากการเปลี่ยนแปลงสภาพภูมิอากาศ
            การสร้างเขื่อน และการทำประมงเกินขนาด ทำให้ความหลากหลายและจำนวนประชากรปลาลดลงอย่างมีนัยสำคัญ
          </Typography>
          <Typography variant="body2" color="text.secondary" fontWeight="medium" gutterBottom sx={{ fontSize: { xs: '1.05rem', md: '1.1rem' } }}>
            พื้นที่เชียงคานถึงปากชมยังขาดการประยุกต์ใช้เทคโนโลยีสารสนเทศอย่างเป็นระบบ โดยมีปัญหาสำคัญ ได้แก่:
          </Typography>
          <List dense>
            {[
              'ขาดข้อมูลเชิงลึกที่เป็นปัจจุบันและครอบคลุมเกี่ยวกับความหลากหลายของพันธุ์ปลา',
              'ประชากรปลาบางชนิดลดลงโดยไม่มีการติดตามด้วยเทคโนโลยีสมัยใหม่อย่างเป็นระบบ',
              'ขาดเครื่องมือเทคโนโลยีสารสนเทศที่มีประสิทธิภาพในการรวบรวม จัดเก็บ และวิเคราะห์ข้อมูลขนาดใหญ่',
              'การมีส่วนร่วมของชุมชนท้องถิ่นในการใช้เทคโนโลยีเพื่อการอนุรักษ์ยังมีจำกัด',
              'ขาดการบูรณาการระหว่างความรู้ท้องถิ่นและข้อมูลทางวิทยาศาสตร์ผ่านระบบ Big Data',
            ].map((item) => (
              <ListItem key={item} disableGutters alignItems="flex-start">
                <ListItemIcon sx={{ minWidth: 32, mt: 0.5 }}>
                  <CheckCircleOutline fontSize="small" color="warning" />
                </ListItemIcon>
                <ListItemText primary={item} primaryTypographyProps={{ color: 'text.secondary', fontSize: { xs: '1.05rem', md: '1.15rem' } }} />
              </ListItem>
            ))}
          </List>
        </SectionCard>

        {/* วัตถุประสงค์ */}
        <SectionCard icon={<Flag />} title="วัตถุประสงค์">
          <List>
            {OBJECTIVES.map((obj, i) => (
              <ListItem key={i} disableGutters alignItems="flex-start">
                <ListItemIcon sx={{ minWidth: 40, mt: 0.5 }}>
                  <Box
                    sx={{
                      width: 30,
                      height: 30,
                      borderRadius: '50%',
                      bgcolor: 'primary.main',
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 16,
                      fontWeight: 'bold',
                    }}
                  >
                    {i + 1}
                  </Box>
                </ListItemIcon>
                <ListItemText primary={obj} primaryTypographyProps={{ color: 'text.secondary', fontSize: { xs: '1.05rem', md: '1.15rem' } }} />
              </ListItem>
            ))}
          </List>
        </SectionCard>

        {/* กรอบการวิจัย/พัฒนา (อินโฟกราฟิก) */}
        <Card variant="outlined" sx={{ mb: 3, borderRadius: 3, overflow: 'hidden' }}>
          <Image
            src="/Framework.png"
            alt="กรอบการวิจัย / พัฒนา — องค์ความรู้จากสายน้ำ สู่การอนุรักษ์ที่ยั่งยืน (6 ขั้นตอน)"
            width={1720}
            height={963}
            sizes="(max-width: 1200px) 100vw, 1152px"
            style={{ width: '100%', height: 'auto', display: 'block' }}
            priority={false}
          />
        </Card>

        {/* Footer note */}
        <Box textAlign="center" sx={{ mt: 4 }}>
          <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.9rem' }}>
            ข้อมูลจากข้อเสนอโครงการวิจัย ระบบ NRIIS (รหัสโครงการ 4825905) · แหล่งทุน กองทุน ววน. ประจำปีงบประมาณ พ.ศ. 2569
          </Typography>
          <Box sx={{ mt: 2 }}>
            <Button variant="outlined" startIcon={<ArrowBack />} onClick={() => router.push('/')}>
              กลับหน้าแรก
            </Button>
          </Box>
        </Box>
      </Container>
    </Box>
  );
}
