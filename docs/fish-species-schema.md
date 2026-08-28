# โครงสร้างข้อมูล collection `fish_species`

สำรวจอัตโนมัติจาก 313 เอกสารในฐานข้อมูล — รันสคริปต์นี้ใหม่ทุกครั้งที่ต้องการเช็คโครงสร้างล่าสุด

| ฟิลด์ (dot-path) | ชนิดข้อมูล | มีในกี่ document | ตัวอย่างค่า |
|---|---|---|---|
| `common_name_thai` | string | 310/313 (99%) | กดแก้วลูกผสม  \|\|  บึกลูกผสม  \|\|  สวายโมง |
| `conservation_notes` | string | 3/313 (1%) |   \|\|    \|\|   |
| `created_at` | timestamp | 3/313 (1%) | 2025-12-27T14:28:24.567Z  \|\|  2025-12-27T14:29:08.018Z  \|\|  2026-05-14T12:04:19.860Z |
| `createdAt` | timestamp | 310/313 (99%) | 2025-11-20T13:36:30.524Z  \|\|  2025-11-20T13:36:29.951Z  \|\|  2025-11-20T13:36:30.066Z |
| `createdBy` | string | 310/313 (99%) | admin  \|\|  admin  \|\|  admin |
| `description` | string | 65/313 (21%) |   \|\|    \|\|   |
| `distribution` | string | 65/313 (21%) |   \|\|    \|\|   |
| `family_english` | string | 310/313 (99%) | Family Bagridae  \|\|  Family Pangasiidae  \|\|  Family Pangasiidae |
| `family_thai` | string | 310/313 (99%) | วงศ์ปลากด  \|\|  วงศ์ปลาสวาย  \|\|  วงศ์ปลาสวาย |
| `group` | string | 313/313 (100%) | วงศ์ปลากด  \|\|  วงศ์ปลาสวาย  \|\|  วงศ์ปลาสวาย |
| `habitat` | string | 65/313 (21%) |   \|\|    \|\|   |
| `image_url` | string | null | 63/313 (20%) | https://firebasestorage.googleapis.com/v0/b/tracking-fish...  \|\|  https://firebasestorage.googleapis.com/v0/b/tracking-fish...  \|\|  https://firebasestorage.googleapis.com/v0/b/tracking-fish... |
| `importedFrom` | string | 310/313 (99%) | fish-data-full.json  \|\|  fish-data-full.json  \|\|  fish-data-full.json |
| `iucn_status` | null | string | 313/313 (100%) | null  \|\|    \|\|  null |
| `key_characteristics` | null | array<string> | 310/313 (99%) | null  \|\|  null  \|\|  null |
| `local_name` | string | 313/313 (100%) | เคิงลูกผสม  \|\|  บิ๊กหวาย  \|\|  สวายโมง |
| `photos` | array<string> | array<empty> | 63/313 (20%) | ["https://firebasestorage.googleapis.com/v0/b/tracking-fi...  \|\|  ["https://firebasestorage.googleapis.com/v0/b/tracking-fi...  \|\|  ["https://firebasestorage.googleapis.com/v0/b/tracking-fi... |
| `scientific_name` | string | 313/313 (100%) | (Hemibagrus wyckioides x H. filamentus)  \|\|  (Pangasianodon hypophthalmus x P. gigas)  \|\|  (Pangasianodon hypophthalmus x Pangasius bocourti) |
| `thai_name` | string | 313/313 (100%) | กดแก้วลูกผสม  \|\|  บึกลูกผสม  \|\|  สวายโมง |
| `updated_at` | timestamp | 3/313 (1%) | 2025-12-27T14:28:24.567Z  \|\|  2025-12-27T14:29:08.018Z  \|\|  2026-05-14T12:04:19.860Z |
| `updatedAt` | timestamp | 311/313 (99%) | 2025-11-20T13:36:30.524Z  \|\|  2026-01-28T12:28:15.634Z  \|\|  2025-11-20T13:36:30.066Z |

> สร้างโดย `scripts/inspect-fish-species-schema.mjs` — ห้ามแก้ไฟล์นี้ด้วยมือ รันสคริปต์ใหม่แทน
