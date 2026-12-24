export const SUBJECT_COLORS = [
  '#A81856', // Notability plum/magenta
  '#3574F8', // Vivid blue
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#8B5CF6', // Violet
  '#06B6D4', // Cyan
  '#EF4444', // Red
  '#EC4899', // Pink
  '#64748B', // Slate
];

export const PEN_COLORS = ["#E14E41","#EDA138","#FCEC61","#5AC561","#307140","#5CC4DB","#4498F7","#1724CB","#EA33CE","#961DC0","#5B2F8B","#8D683D","#000000","#969696","#D9D9D9","#FFFFFF"];

export const HIGHLIGHTER_COLORS = [
  '#FFF281',
  '#FFA96B',
  '#FF7A7A',
  '#92E6D7',
  '#B4F079',
  '#9B8CF2',
];

export const STICKY_COLORS = [
  { id: 'yellow', bg: '#FFF281', header: '#FBE55B', text: '#3E3513', label: '柠檬黄' },
  { id: 'orange', bg: '#FFB37B', header: '#F8924C', text: '#4A2510', label: '暖橙' },
  { id: 'coral', bg: '#FF7A7A', header: '#F46060', text: '#4A1515', label: '珊瑚红' },
  { id: 'mint', bg: '#91E7E3', header: '#72D9C7', text: '#114139', label: '薄荷绿' },
  { id: 'lime', bg: '#B4F079', header: '#9CE45A', text: '#244012', label: '青柠绿' },
  { id: 'purple', bg: '#9B8CF2', header: '#8472EA', text: '#1E164A', label: '丁香紫' },
];

export const PEN_THICKNESS_STEPS = [
  1, 1.5, 2, 2.8, 3.6, 4.6, 5.8, 7.2, 8.8, 10.6, 12.8, 15.5, 18.5, 22,
];

export const PAPER_COLORS = [
  { id: 'white', value: '#FFFFFF', label: '纯白' },
  { id: 'cream', value: '#FCF9EE', label: '护眼米黄' },
  { id: 'mint', value: '#F2F9F4', label: '淡绿' },
  { id: 'blue', value: '#F2F7FC', label: '浅蓝' },
  { id: 'dark', value: '#1E2025', label: '深色' },
];

export const PAPER_TYPES = [
  { id: 'blank', label: '空白' },
  { id: 'lined', label: '横线' },
  { id: 'grid', label: '网格' },
  { id: 'dotted', label: '点阵' },
];

export const SHAPE_TYPES = [
  { id: 'line', label: '直线' },
  { id: 'rect', label: '矩形' },
  { id: 'circle', label: '椭圆' },
  { id: 'triangle', label: '三角形' },
  { id: 'star', label: '星形' },
  { id: 'diamond', label: '菱形' },
  { id: 'hexagon', label: '多边形' },
];

export const STARTER_TEMPLATES = [
  {
    id: 'lined',
    title: '横线笔记',
    paperType: 'lined',
    paperColor: '#FFFFFF',
    lineSpacing: 28,
    isWhiteboard: false,
  },
  {
    id: 'whiteboard',
    title: '点阵白板',
    paperType: 'dotted',
    paperColor: '#FFFFFF',
    lineSpacing: 38,
    isWhiteboard: true,
  },
  {
    id: 'grid',
    title: '方格草稿',
    paperType: 'grid',
    paperColor: '#FFFFFF',
    lineSpacing: 24,
    isWhiteboard: false,
  },
  {
    id: 'dark',
    title: '深色计划 (Dark)',
    paperType: 'lined',
    paperColor: '#1E2025',
    lineSpacing: 28,
    isWhiteboard: false,
  },
];

export const PEN_WIDTHS = [1.5, 2.5, 4, 6.5, 10];
export const HIGHLIGHTER_WIDTHS = [10, 16, 22, 30];

export const DEFAULT_PAPER = {
  paperType: 'lined',
  paperColor: '#FFFFFF',
  lineSpacing: 28,
  width: 612,
  height: 792,
};

export function createClientId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function formatChineseDateHeader(date = new Date()) {
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  return `${date.getMonth() + 1}月${date.getDate()}日${weekdays[date.getDay()]}`;
}

export function formatRelativeTime(iso) {
  if (!iso) return '从未';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)} 天前`;
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
