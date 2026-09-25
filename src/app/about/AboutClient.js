'use client';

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
  Groups,
  Summarize,
  Lightbulb,
  Flag,
  AccountTree,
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

const FRAMEWORK = [
  { no: '1', title: 'การศึกษาและรวบรวมข้อมูล', detail: 'สำรวจความหลากหลายของพันธุ์ปลา รวบรวมข้อมูลจากการสำรวจภาคสนามและความรู้ท้องถิ่นผ่านการสัมภาษณ์ ศึกษาการแพร่กระจายและสถานภาพประชากรปลา' },
  { no: '2', title: 'การพัฒนาฐานข้อมูลดิจิทัล', detail: 'ออกแบบโครงสร้างฐานข้อมูลที่เหมาะสม พัฒนาระบบจัดการและนำเข้าข้อมูลจากทั้งนักวิจัยและชุมชน พร้อมเครื่องมือวิเคราะห์และแสดงผล' },
  { no: '3', title: 'การพัฒนาระบบติดตามระยะยาว', detail: 'ออกแบบวิธีเก็บข้อมูลระยะยาว พัฒนาแอปพลิเคชันมือถือสำหรับบันทึกข้อมูลภาคสนาม และระบบแจ้งเตือนการเปลี่ยนแปลงที่สำคัญของประชากรปลา' },
  { no: '4', title: 'การบูรณาการความรู้และการมีส่วนร่วมของชุมชน', detail: 'จัดทำแผนที่ความรู้ท้องถิ่น ตรวจสอบยืนยันข้อมูลระหว่างความรู้ท้องถิ่นกับข้อมูลวิทยาศาสตร์ อบรมและสร้างเครือข่ายอาสาสมัครในชุมชน' },
  { no: '5', title: 'การพัฒนาแนวทางใช้ฐานข้อมูลเพื่อการอนุรักษ์', detail: 'วิเคราะห์แนวโน้ม สร้างแบบจำลองพยากรณ์การเปลี่ยนแปลงประชากรปลา สร้างดัชนีชี้วัด และจัดทำข้อเสนอแนะเชิงนโยบาย' },
  { no: '6', title: 'การเผยแพร่และการนำไปใช้ประโยชน์', detail: 'พัฒนาแพลตฟอร์มออนไลน์เผยแพร่ข้อมูลสู่สาธารณะ จัดทำสื่อการเรียนรู้ และสร้างความร่วมมือกับหน่วยงานที่เกี่ยวข้อง' },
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
          <Typography variant="h6" fontWeight="bold">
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
              <Typography variant="subtitle1" fontWeight="bold" color="text.primary">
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
          <Typography variant="h4" fontWeight="bold" gutterBottom sx={{ lineHeight: 1.35 }}>
            การประยุกต์ใช้เทคโนโลยีสารสนเทศและ Big Data เพื่อการบูรณาการ อนุรักษ์
            และจัดการความหลากหลายทางชีวภาพของพันธุ์ปลาในแม่น้ำโขงอย่างยั่งยืน
          </Typography>
          <Typography variant="subtitle1" sx={{ opacity: 0.9, mb: 2 }}>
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
          <Typography variant="body2" color="text.secondary" gutterBottom>
            ชื่อโครงการ (ภาษาไทย)
          </Typography>
          <Typography variant="body1" fontWeight="medium" paragraph>
            การประยุกต์ใช้เทคโนโลยีสารสนเทศและ Big Data เพื่อการบูรณาการ อนุรักษ์
            และจัดการความหลากหลายทางชีวภาพของพันธุ์ปลาในแม่น้ำโขงอย่างยั่งยืน:
            กรณีศึกษาพื้นที่อำเภอเชียงคานถึงปากชม จังหวัดเลย
          </Typography>
          <Divider sx={{ my: 2 }} />
          <Typography variant="body2" color="text.secondary" gutterBottom>
            ชื่อโครงการ (ภาษาอังกฤษ)
          </Typography>
          <Typography variant="body1" fontWeight="medium" sx={{ fontStyle: 'italic' }}>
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
        <SectionCard icon={<Groups />} title="คณะผู้วิจัย">
          <TableContainer component={Paper} variant="outlined" sx={{ borderRadius: 2 }}>
            <Table size="small">
              <TableHead>
                <TableRow sx={{ bgcolor: 'grey.100' }}>
                  <TableCell sx={{ fontWeight: 'bold' }}>ชื่อ - สกุล</TableCell>
                  <TableCell sx={{ fontWeight: 'bold' }}>ตำแหน่ง</TableCell>
                  <TableCell sx={{ fontWeight: 'bold' }}>สังกัด</TableCell>
                  <TableCell sx={{ fontWeight: 'bold' }} align="right">สัดส่วน</TableCell>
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
                    <TableCell align="right">{r.share}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <Typography variant="caption" color="text.secondary" sx={{ mt: 1.5, display: 'block' }}>
            สังกัดมหาวิทยาลัยราชภัฏเลย
          </Typography>
        </SectionCard>

        {/* บทสรุปข้อเสนอโครงการ */}
        <SectionCard icon={<Summarize />} title="บทสรุปข้อเสนอโครงการ">
          <Typography variant="body1" color="text.secondary" paragraph sx={{ lineHeight: 1.9 }}>
            โครงการวิจัยนี้มุ่งเน้นการประยุกต์ใช้เทคโนโลยีสารสนเทศและ Big Data
            เพื่อการอนุรักษ์และติดตามความหลากหลายของพันธุ์ปลาในแม่น้ำโขง
            โดยเฉพาะในพื้นที่อำเภอเชียงคานถึงปากชม จังหวัดเลย
            วัตถุประสงค์หลักคือการสร้างเครื่องมือที่มีประสิทธิภาพในการเก็บรวบรวม จัดเก็บ
            และวิเคราะห์ข้อมูลชนิดพันธุ์ปลา โดยใช้วิธีผสมผสานระหว่างการสำรวจภาคสนาม
            การสัมภาษณ์ชาวประมงท้องถิ่น และการใช้เทคโนโลยีดิจิทัล
          </Typography>
          <Typography variant="body1" color="text.secondary" paragraph sx={{ lineHeight: 1.9 }}>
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
          <Typography variant="body1" color="text.secondary" paragraph sx={{ lineHeight: 1.9 }}>
            แม่น้ำโขงเป็นระบบนิเวศน้ำจืดที่มีความสำคัญระดับโลกและมีความหลากหลายทางชีวภาพสูง
            โดยเฉพาะพันธุ์ปลา ซึ่งมีบทบาทสำคัญต่อความมั่นคงทางอาหารและเศรษฐกิจของชุมชนริมฝั่ง
            อย่างไรก็ตาม ในหลายทศวรรษที่ผ่านมา ระบบนิเวศได้รับผลกระทบจากการเปลี่ยนแปลงสภาพภูมิอากาศ
            การสร้างเขื่อน และการทำประมงเกินขนาด ทำให้ความหลากหลายและจำนวนประชากรปลาลดลงอย่างมีนัยสำคัญ
          </Typography>
          <Typography variant="body2" color="text.secondary" fontWeight="medium" gutterBottom>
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
                <ListItemText primary={item} primaryTypographyProps={{ color: 'text.secondary' }} />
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
                      width: 26,
                      height: 26,
                      borderRadius: '50%',
                      bgcolor: 'primary.main',
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 14,
                      fontWeight: 'bold',
                    }}
                  >
                    {i + 1}
                  </Box>
                </ListItemIcon>
                <ListItemText primary={obj} primaryTypographyProps={{ color: 'text.secondary' }} />
              </ListItem>
            ))}
          </List>
        </SectionCard>

        {/* กรอบการวิจัย/พัฒนา */}
        <SectionCard icon={<AccountTree />} title="กรอบการวิจัย / พัฒนา">
          <Stack spacing={2}>
            {FRAMEWORK.map((f) => (
              <Box key={f.no} display="flex" gap={2}>
                <Box
                  sx={{
                    flexShrink: 0,
                    width: 40,
                    height: 40,
                    borderRadius: 2,
                    bgcolor: 'secondary.main',
                    color: '#fff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 'bold',
                  }}
                >
                  {f.no}
                </Box>
                <Box>
                  <Typography variant="subtitle1" fontWeight="bold">
                    {f.title}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
                    {f.detail}
                  </Typography>
                </Box>
              </Box>
            ))}
          </Stack>
        </SectionCard>

        {/* Footer note */}
        <Box textAlign="center" sx={{ mt: 4 }}>
          <Typography variant="caption" color="text.secondary">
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
