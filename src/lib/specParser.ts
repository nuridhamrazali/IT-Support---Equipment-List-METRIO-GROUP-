export interface SeparatedModelSpecs {
  model: string;
  cpu: string;
  ram: string;
  storage: string;
}

const CPU_PATTERN =
  /\b(?:intel\s*)?(?:core\s*)?(?:ultra\s*[579](?:[-\s]*\d{3,4}[a-z0-9]*)?|i[3579](?:[-\s]*\d{3,5}[a-z0-9]*)?)\b|\b(?:amd\s*)?(?:ryzen(?:\s*pro)?\s*[3579](?:[-\s]*\d{4,5}[a-z0-9]*)?|athlon(?:[-\s]*\d{4}[a-z0-9]*)?|threadripper)\b|\b(?:xeon|pentium|celeron|core\s*2\s*duo|core\s*duo|intel\s*n\d{3,4})\b|\b(?:apple\s*)?m[1-5](?:\s*(?:pro|max|ultra))?\b/i;

const TRAILING_CPU_EXTRACT_PATTERN =
  /^(.*?)(?:\s+|\s*[-–—]\s*)((?:intel\s+)?(?:core\s+)?(?:ultra\s+[579][-\s]*\d{3,4}[a-z0-9]*|i[3579][-\s]*\d{3,5}[a-z0-9]*)|(?:amd\s+)?ryzen(?:\s+pro)?\s*[3579][-\s]*\d{4,5}[a-z0-9]*|(?:xeon|pentium|celeron)(?:\s+[a-z0-9-]+)?)$/i;

export function classifySpecToken(token: string): 'cpu' | 'ram' | 'storage' | null {
  const t = token.trim();
  if (!t) return null;
  const lower = t.toLowerCase();

  // 1. Explicit RAM indicators
  if (/\b(ram|ddr\d*|lpddr\d*|sodimm|dimm|memory|mhz)\b/i.test(lower)) {
    return 'ram';
  }

  // 2. Explicit Storage indicators
  if (/\b(ssd|hdd|nvme|m\.?2|sata|emmc|storage|hard\s*disk|solid\s*state)\b/i.test(lower)) {
    return 'storage';
  }

  // 3. CPU indicators
  if (CPU_PATTERN.test(lower)) {
    return 'cpu';
  }

  // 4. Bare capacity without RAM / SSD / HDD suffix (e.g. "512GB", "1TB", "8GB", "16GB")
  if (/\b\d+(?:\.\d+)?\s*tb\b/i.test(lower)) {
    return 'storage';
  }
  const gbMatch = lower.match(/\b(\d+(?:\.\d+)?)\s*gb\b/i);
  if (gbMatch) {
    const gbValue = Number.parseFloat(gbMatch[1]);
    if (gbValue >= 120) return 'storage';
    if (gbValue > 0 && gbValue <= 96) return 'ram';
  }

  return null;
}

function assignClassifiedTokens(tokens: string[]): {
  cpu: string;
  ram: string;
  storage: string;
  matchedCount: number;
  leadingUnmatched: string[];
} {
  const cpus: string[] = [];
  const rams: string[] = [];
  const storages: string[] = [];
  const leadingUnmatched: string[] = [];
  let seenSpec = false;

  for (const raw of tokens) {
    const token = raw.trim();
    if (!token) continue;
    const kind = classifySpecToken(token);
    if (kind === 'cpu') {
      seenSpec = true;
      cpus.push(token);
    } else if (kind === 'ram') {
      seenSpec = true;
      rams.push(token);
    } else if (kind === 'storage') {
      seenSpec = true;
      storages.push(token);
    } else if (!seenSpec) {
      leadingUnmatched.push(token);
    }
  }

  return {
    cpu: cpus.join(' + '),
    ram: rams.join(' + '),
    storage: storages.join(' + '),
    matchedCount: cpus.length + rams.length + storages.length,
    leadingUnmatched,
  };
}

/**
 * Splits combined legacy Model strings like:
 * - "DELL OPTIPLEX 3060, I3-8100/512GB/8GB RAM"
 * - "HP ZBOOK FIREFLY 14 G8, I7-1165G7/512GB SSD/16GB RAM"
 * - "DELL LATITUDE 5520 / I7-1185G7 / 512GB / 16GB RAM"
 * - "HP PROBOOK 440 G8 (i5-1135G7/256GB SSD/16GB RAM)"
 * into separate Model, CPU, RAM, and SSD / HDD values without altering clean models
 * or overwriting explicitly populated CPU / RAM / Storage fields.
 */
export function splitModelAndSpecs(
  rawModel: string,
  rawCpu = '',
  rawRam = '',
  rawStorage = ''
): SeparatedModelSpecs {
  const modelInput = (rawModel || '').trim();
  const existingCpu = (rawCpu || '').trim();
  const existingRam = (rawRam || '').trim();
  const existingStorage = (rawStorage || '').trim();

  if (!modelInput) {
    return {
      model: '',
      cpu: existingCpu,
      ram: existingRam,
      storage: existingStorage,
    };
  }

  if (existingCpu && existingRam && existingStorage) {
    return {
      model: modelInput,
      cpu: existingCpu,
      ram: existingRam,
      storage: existingStorage,
    };
  }

  let parsedModel = modelInput;
  let parsedCpu = '';
  let parsedRam = '';
  let parsedStorage = '';

  // Case 1: Parenthesized spec block at the end, e.g. "HP PROBOOK 440 G8 (i5-1135G7/16GB/512GB SSD)"
  const parenMatch = modelInput.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  if (parenMatch) {
    const left = parenMatch[1].trim();
    const insideTokens = parenMatch[2].split(/[/,|]+/);
    const classified = assignClassifiedTokens(insideTokens);
    if (left && classified.matchedCount >= 1) {
      parsedModel = left;
      parsedCpu = classified.cpu;
      parsedRam = classified.ram;
      parsedStorage = classified.storage;
    }
  }

  // Case 2: Comma-separated model and spec block, e.g. "DELL OPTIPLEX 3060, I3-8100/512GB/8GB RAM"
  if (!parsedCpu && !parsedRam && !parsedStorage && modelInput.includes(',')) {
    const commaIdx = modelInput.indexOf(',');
    const left = modelInput.slice(0, commaIdx).trim();
    const right = modelInput.slice(commaIdx + 1).trim();
    const rightTokens = right.split(/[/,|]+/);
    const classified = assignClassifiedTokens(rightTokens);
    if (left && classified.matchedCount >= 1) {
      parsedModel =
        classified.leadingUnmatched.length > 0
          ? `${left}, ${classified.leadingUnmatched.join(', ')}`
          : left;
      parsedCpu = classified.cpu;
      parsedRam = classified.ram;
      parsedStorage = classified.storage;
    }
  }

  // Case 3: Slash-separated without comma, e.g. "DELL LATITUDE 5520 / I7-1185G7 / 512GB / 16GB RAM"
  // or "LENOVO THINKPAD P15V i7-10850H/512GB/32GB RAM"
  if (!parsedCpu && !parsedRam && !parsedStorage && modelInput.includes('/')) {
    const segments = modelInput.split('/').map((s) => s.trim()).filter(Boolean);
    if (segments.length >= 2) {
      const firstSeg = segments[0];
      const tailTokens = segments.slice(1);
      const tailClassified = assignClassifiedTokens(tailTokens);
      if (tailClassified.matchedCount >= 1) {
        const trailingCpuMatch = firstSeg.match(TRAILING_CPU_EXTRACT_PATTERN);
        if (
          trailingCpuMatch &&
          trailingCpuMatch[1].trim() &&
          classifySpecToken(trailingCpuMatch[2]) === 'cpu'
        ) {
          parsedModel = trailingCpuMatch[1].trim();
          parsedCpu = trailingCpuMatch[2].trim();
          parsedRam = tailClassified.ram;
          parsedStorage = tailClassified.storage;
        } else {
          const allClassified = assignClassifiedTokens(segments);
          if (allClassified.leadingUnmatched.length > 0) {
            parsedModel = allClassified.leadingUnmatched.join(' / ');
            parsedCpu = allClassified.cpu;
            parsedRam = allClassified.ram;
            parsedStorage = allClassified.storage;
          }
        }
      }
    }
  }

  // Case 4: Dash-separated spec tail without slashes, e.g. "Dell Latitude 5420 - i5-1135G7 16GB 512GB"
  if (!parsedCpu && !parsedRam && !parsedStorage) {
    const spaceSpecMatch = modelInput.match(
      /^(.*?)(?:\s+|\s*[-–—]\s*)((?:intel\s+)?(?:core\s+)?(?:ultra\s+[579][-\s]*\d{3,4}[a-z0-9]*|i[3579][-\s]*\d{3,5}[a-z0-9]*)|(?:amd\s+)?ryzen(?:\s+pro)?\s*[3579][-\s]*\d{4,5}[a-z0-9]*)\s+(.+)$/i
    );
    if (spaceSpecMatch && spaceSpecMatch[1].trim()) {
      const tailTokens = spaceSpecMatch[3].trim().split(/\s+(?=\d+\s*(?:GB|TB)\b)/i);
      const classified = assignClassifiedTokens([spaceSpecMatch[2], ...tailTokens]);
      if (classified.matchedCount >= 2) {
        parsedModel = spaceSpecMatch[1].trim();
        parsedCpu = classified.cpu;
        parsedRam = classified.ram;
        parsedStorage = classified.storage;
      }
    }
  }

  return {
    model: parsedModel || modelInput,
    cpu: existingCpu || parsedCpu,
    ram: existingRam || parsedRam,
    storage: existingStorage || parsedStorage,
  };
}

export function matchesCpuFilter(cpuValue: string | undefined, filterValue: string): boolean {
  const filterLower = filterValue.trim().toLowerCase();
  if (!filterLower) return true;
  const cpuLower = (cpuValue || '').trim().toLowerCase();
  if (!cpuLower) return false;

  if (cpuLower.includes(filterLower)) return true;

  if (filterLower === 'intel') {
    return (
      cpuLower.includes('intel') ||
      /\bi[3579](?:[-\s]|$)|xeon|pentium|celeron|ultra\s*[579]/i.test(cpuLower)
    );
  }

  const intelTier = filterLower.match(/^intel\s+(i[3579])$/);
  if (intelTier) {
    const tier = intelTier[1];
    return new RegExp(`\\b${tier}(?:[-\\s\\d]|$)`, 'i').test(cpuLower);
  }

  return false;
}
