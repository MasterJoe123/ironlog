import type {
  AppLanguage,
  CardioType,
  EquipmentType,
  LateralityType,
  MealCategory,
  MuscleGroup,
  TrainingGoal,
} from '../types/models';

export const UI_STRINGS = {
  'zh-HK': {
    // Navigation & Header
    navDashboard: '儀表板',
    navWorkout: '訓練中',
    navAnalytics: '數據',
    navSettings: '設定',
    skipToContent: '跳至主內容',
    offlineMode: '離線模式',
    instantSave: '即時存檔',
    loading: '載入中…',

    // Dashboard
    latestBodyMetrics: '最新身體數據',
    logBtn: '記錄',
    weight: '體重',
    bodyFat: '體脂率',
    leanMass: '瘦體重',
    waist: '腰圍',
    daysAgoPrefix: '距離上次更新',
    daysAgoSuffix: '天',
    tapToLogFirst: '點擊記錄首次數據',

    todayNutritionTitle: '今日熱量 / 蛋白質進度',
    logMealBtn: '記飲食',
    todayIntake: '今日攝取',
    burnLabel: '消耗',
    protein: '蛋白質',
    proteinTarget: '參考',
    carbs: '碳水',
    fat: '脂肪',
    todayMealsDetail: '今日明細',
    noMealsToday: '今日尚未記錄飲食，點右上角「+ 記飲食」拍照或口語快記。',

    aiCoachSummaryTitle: 'AI 教練總結',
    dailySummaryTab: '今日總結',
    weeklySummaryTab: '本週回顧',
    generateDailySummary: '生成今日全局點評',
    generateWeeklySummary: '生成本週全局回顧',
    regenerate: '重新生成',
    analyzing: 'AI 教練分析中…',
    dailySummaryHint: '整合今日重訓、有氧/步行、飲食攝取與熱量赤字，生成因材施教的專屬點評並永久存檔。',
    weeklySummaryHint: '回顧本週 7 天所有重訓漸進超負荷、有氧步行、飲食蛋白質與熱量赤字表現並永久存檔。',
    goSetApiKey: '前往設定 API Key',

    workoutInProgress: '訓練進行中',
    returnToWorkout: '返回現場記錄畫面',
    startBlankWorkout: '開始空白訓練',
    copyLastWorkout: '複製上次課表開練',
    recentRecordsTitle: '近期訓練紀錄',
    recentCountPrefix: '近',
    recentCountSuffix: '筆',
    noRecentRecords: '還未有已完成的訓練或有氧紀錄',
    noRecentRecordsSub: '完成重訓、有氧或戶外步行後，都會統一顯示於此並自動估算消耗熱量。',

    // Workout View
    startStrengthTitle: '開始今日重訓',
    copyLastFull: '複製最近一次訓練課表',
    copyLastEmptyHint: '完成首次重訓後，即可一鍵複製上次課表',
    standaloneCardioTitle: '獨立有氧 / 步行紀錄',
    postStrengthCardioTitle: '重訓後有氧訓練',
    workoutDuration: '訓練時間',
    completedSetsAndVol: '完成組數 / 總量',
    finishWorkout: '結束訓練',
    addStrengthExercise: '新增重訓動作',
    discardWorkout: '放棄本次訓練',

    // Analytics
    exerciseGrowthTitle: '動作重量與 e1RM 成長',
    weeklyDeficitTitle: '每週熱量收支與赤字',
    muscleSetsTitle: '各肌群訓練總組數',
    weeklyBurnTitle: '每週運動消耗趨勢',
    bodyTrendTitle: '體重與體脂變化趨勢',
    prLeaderboardTitle: '歷史 PR 總覽',
    thisWeek: '本週',
    last4Weeks: '近 4 週',
    last7Days: '近 7 天',
    allGroups: '全部',

    // Settings
    languageTitle: '介面與 AI 語言',
    aiApiTitle: 'AI 教練與飲食辨識接口',
    localOnlyBadge: '僅存於本機',
    modeGemini: '模式 A：Google Gemini',
    modeOpenAi: '模式 B：OpenAI 相容',
    modelNameLabel: '模型名稱',
    fetchModelsBtn: '讀取最新可用模型',
    fetchingModels: '讀取模型清單中…',
    vercelProxyLabel: '啟用內建免 VPN 中轉（推薦香港用戶）',
    vercelProxyHint: '部署至 Vercel 後透過日本/美國節點即時轉發，不儲存你的 API Key；本地 localhost 建議關閉直連。',
    autoCoachLabel: '結束訓練後自動觸發 AI 教練點評',
    autoMode: '自動',
    manualMode: '手動按鈕',
    testAiConnection: '測試 AI 連線',
    testingAi: '連線測試中…',
    profileTitle: '個人檔案與基礎消耗',
    backupTitle: '資料備份與匯出',
    restTimerTitle: '組間休息計時器設定',
    exerciseLibTitle: '動作庫與加碼間距',
    addExerciseBtn: '新增動作',
  },
  'zh-CN': {
    navDashboard: '仪表板',
    navWorkout: '训练中',
    navAnalytics: '数据',
    navSettings: '设置',
    skipToContent: '跳至主内容',
    offlineMode: '离线模式',
    instantSave: '即时存档',
    loading: '加载中…',

    latestBodyMetrics: '最新身体数据',
    logBtn: '记录',
    weight: '体重',
    bodyFat: '体脂率',
    leanMass: '瘦体重',
    waist: '腰围',
    daysAgoPrefix: '距上次更新',
    daysAgoSuffix: '天',
    tapToLogFirst: '点击记录首次数据',

    todayNutritionTitle: '今日热量 / 蛋白质进度',
    logMealBtn: '记饮食',
    todayIntake: '今日摄入',
    burnLabel: '消耗',
    protein: '蛋白质',
    proteinTarget: '参考',
    carbs: '碳水',
    fat: '脂肪',
    todayMealsDetail: '今日明细',
    noMealsToday: '今日尚未记录饮食，点右上角“+ 记饮食”拍照或口语快记。',

    aiCoachSummaryTitle: 'AI 教练总结',
    dailySummaryTab: '今日总结',
    weeklySummaryTab: '本周回顾',
    generateDailySummary: '生成今日全局点评',
    generateWeeklySummary: '生成本周全局回顾',
    regenerate: '重新生成',
    analyzing: 'AI 教练分析中…',
    dailySummaryHint: '整合今日重训、有氧/步行、饮食摄入与热量赤字，生成因材施教的专属点评并永久存档。',
    weeklySummaryHint: '回顾本周 7 天所有重训渐进超负荷、有氧步行、饮食蛋白质与热量赤字表现并永久存档。',
    goSetApiKey: '前往设置 API Key',

    workoutInProgress: '训练进行中',
    returnToWorkout: '返回现场记录画面',
    startBlankWorkout: '开始空白训练',
    copyLastWorkout: '复制上次课表开练',
    recentRecordsTitle: '近期训练记录',
    recentCountPrefix: '近',
    recentCountSuffix: '条',
    noRecentRecords: '尚未有已完成的训练或有氧记录',
    noRecentRecordsSub: '完成重训、有氧或户外步行后，都会统一显示于此并自动估算消耗热量。',

    startStrengthTitle: '开始今日重训',
    copyLastFull: '复制最近一次训练课表',
    copyLastEmptyHint: '完成首次重训后，即可一键复制上次课表',
    standaloneCardioTitle: '独立有氧 / 步行记录',
    postStrengthCardioTitle: '重训后有氧训练',
    workoutDuration: '训练时间',
    completedSetsAndVol: '完成组数 / 总量',
    finishWorkout: '结束训练',
    addStrengthExercise: '新增重训动作',
    discardWorkout: '放弃本次训练',

    exerciseGrowthTitle: '动作重量与 e1RM 成长',
    weeklyDeficitTitle: '每周热量收支与赤字',
    muscleSetsTitle: '各肌群训练总组数',
    weeklyBurnTitle: '每周运动消耗趋势',
    bodyTrendTitle: '体重与体脂变化趋势',
    prLeaderboardTitle: '历史 PR 总览',
    thisWeek: '本周',
    last4Weeks: '近 4 周',
    last7Days: '近 7 天',
    allGroups: '全部',

    languageTitle: '界面与 AI 语言',
    aiApiTitle: 'AI 教练与饮食识别接口',
    localOnlyBadge: '仅存于本机',
    modeGemini: '模式 A：Google Gemini',
    modeOpenAi: '模式 B：OpenAI 兼容',
    modelNameLabel: '模型名称',
    fetchModelsBtn: '读取最新可用模型',
    fetchingModels: '读取模型清单中…',
    vercelProxyLabel: '启用内置免 VPN 中转（推荐港澳/内地用户）',
    vercelProxyHint: '部署至 Vercel 后通过日本/美国节点实时转发，不存储你的 API Key；本地 localhost 建议关闭直连。',
    autoCoachLabel: '结束训练后自动触发 AI 教练点评',
    autoMode: '自动',
    manualMode: '手动按钮',
    testAiConnection: '测试 AI 连接',
    testingAi: '连接测试中…',
    profileTitle: '个人档案与基础消耗',
    backupTitle: '数据备份与导出',
    restTimerTitle: '组间休息计时器设置',
    exerciseLibTitle: '动作库与加码间距',
    addExerciseBtn: '新增动作',
  },
  en: {
    navDashboard: 'Home',
    navWorkout: 'Train',
    navAnalytics: 'Stats',
    navSettings: 'Settings',
    skipToContent: 'Skip to content',
    offlineMode: 'Offline',
    instantSave: 'Auto-Saved',
    loading: 'Loading…',

    latestBodyMetrics: 'Latest Body Metrics',
    logBtn: 'Log',
    weight: 'Weight',
    bodyFat: 'Body Fat',
    leanMass: 'Lean Mass',
    waist: 'Waist',
    daysAgoPrefix: 'Updated',
    daysAgoSuffix: 'd ago',
    tapToLogFirst: 'Tap to log first entry',

    todayNutritionTitle: 'Today Calories / Protein',
    logMealBtn: 'Log Meal',
    todayIntake: 'Intake',
    burnLabel: 'Burn',
    protein: 'Protein',
    proteinTarget: 'Target',
    carbs: 'Carbs',
    fat: 'Fat',
    todayMealsDetail: 'Today Meals',
    noMealsToday: 'No meals logged today. Tap "+ Log Meal" to snap a photo or type naturally.',

    aiCoachSummaryTitle: 'AI Coach Summary',
    dailySummaryTab: 'Today',
    weeklySummaryTab: 'Weekly',
    generateDailySummary: 'Generate Today Review',
    generateWeeklySummary: 'Generate Weekly Review',
    regenerate: 'Regenerate',
    analyzing: 'AI Coach analyzing…',
    dailySummaryHint: 'Combines today’s lifting, cardio/walks, nutrition intake, and calorie deficit into a saved review.',
    weeklySummaryHint: 'Reviews the past 7 days of progressive overload, cardio, protein, and weekly calorie balance.',
    goSetApiKey: 'Configure API Key',

    workoutInProgress: 'Workout Active',
    returnToWorkout: 'Resume Live Session',
    startBlankWorkout: 'Start Blank Workout',
    copyLastWorkout: 'Copy Last Workout',
    recentRecordsTitle: 'Recent Activity',
    recentCountPrefix: 'Latest',
    recentCountSuffix: '',
    noRecentRecords: 'No completed workouts or cardio yet',
    noRecentRecordsSub: 'Completed lifting, cardio, and walks appear here with estimated calorie burn.',

    startStrengthTitle: 'Start Strength Session',
    copyLastFull: 'Copy Last Workout Plan',
    copyLastEmptyHint: 'Complete your first workout to enable 1-tap cloning',
    standaloneCardioTitle: 'Standalone Cardio / Walk',
    postStrengthCardioTitle: 'Post-Workout Cardio',
    workoutDuration: 'Elapsed',
    completedSetsAndVol: 'Sets / Volume',
    finishWorkout: 'Finish',
    addStrengthExercise: 'Add Exercise',
    discardWorkout: 'Discard Session',

    exerciseGrowthTitle: 'Weight & e1RM Progression',
    weeklyDeficitTitle: '7-Day Calorie Balance & Deficit',
    muscleSetsTitle: 'Sets per Muscle Group',
    weeklyBurnTitle: 'Weekly Active Burn Trend',
    bodyTrendTitle: 'Body Weight & Fat Trend',
    prLeaderboardTitle: 'All-Time PRs',
    thisWeek: 'This Week',
    last4Weeks: 'Last 4 Wks',
    last7Days: 'Last 7 Days',
    allGroups: 'All',

    languageTitle: 'App & AI Language',
    aiApiTitle: 'AI Coach & Vision API',
    localOnlyBadge: 'Stored Locally',
    modeGemini: 'Mode A: Google Gemini',
    modeOpenAi: 'Mode B: OpenAI-Compat',
    modelNameLabel: 'Model Name',
    fetchModelsBtn: 'Fetch Latest Models',
    fetchingModels: 'Fetching models…',
    vercelProxyLabel: 'Use Built-in No-VPN Proxy (HK Recommended)',
    vercelProxyHint: 'Forwards via Vercel hnd1/sfo1 edge without storing your API key. Keep off on localhost.',
    autoCoachLabel: 'Auto-generate AI Coach after workout',
    autoMode: 'Auto',
    manualMode: 'Manual',
    testAiConnection: 'Test AI Connection',
    testingAi: 'Testing…',
    profileTitle: 'Profile & Baseline BMR',
    backupTitle: 'Backup & Export',
    restTimerTitle: 'Rest Timer Defaults',
    exerciseLibTitle: 'Exercise Library & Steps',
    addExerciseBtn: 'Add Exercise',
  },
} as const;

export type UiStringKey = keyof (typeof UI_STRINGS)['zh-HK'];

export function t(lang: AppLanguage, key: UiStringKey): string {
  return UI_STRINGS[lang][key] ?? UI_STRINGS['zh-HK'][key];
}

export function translateMuscleGroup(lang: AppLanguage, group: MuscleGroup): string {
  if (lang === 'zh-HK') return group;
  if (lang === 'zh-CN') {
    const map: Record<MuscleGroup, string> = {
      胸: '胸',
      背: '背',
      肩: '肩',
      腿: '腿',
      二頭: '二头',
      三頭: '三头',
      核心: '核心',
    };
    return map[group];
  }
  const enMap: Record<MuscleGroup, string> = {
    胸: 'Chest',
    背: 'Back',
    肩: 'Shoulders',
    腿: 'Legs',
    二頭: 'Biceps',
    三頭: 'Triceps',
    核心: 'Core',
  };
  return enMap[group];
}

export function translateEquipment(lang: AppLanguage, eq: EquipmentType): string {
  if (lang === 'zh-HK') return eq;
  if (lang === 'zh-CN') {
    const map: Record<EquipmentType, string> = {
      固定器械: '固定器械',
      龍門架: '龙门架',
      啞鈴: '哑铃',
      槓鈴: '杠铃',
      自重: '自重',
    };
    return map[eq];
  }
  const enMap: Record<EquipmentType, string> = {
    固定器械: 'Machine',
    龍門架: 'Cable',
    啞鈴: 'Dumbbell',
    槓鈴: 'Barbell',
    自重: 'Bodyweight',
  };
  return enMap[eq];
}

export function translateLaterality(lang: AppLanguage, lat: LateralityType): string {
  if (lang === 'zh-HK') return lat;
  if (lang === 'zh-CN') return lat === '單邊輪流' ? '单边轮流' : '双边';
  return lat === '單邊輪流' ? 'Unilateral' : 'Bilateral';
}

export function translateCardioLabel(lang: AppLanguage, type: CardioType): string {
  if (lang === 'zh-HK') {
    const map: Record<CardioType, string> = {
      treadmill_walk: '跑步機 — 快走 / 爬坡',
      treadmill_run: '跑步機 — 跑步',
      elliptical: '橢圓機',
      outdoor_walk: '戶外步行',
    };
    return map[type];
  }
  if (lang === 'zh-CN') {
    const map: Record<CardioType, string> = {
      treadmill_walk: '跑步机 — 快走 / 爬坡',
      treadmill_run: '跑步机 — 跑步',
      elliptical: '椭圆机',
      outdoor_walk: '户外步行',
    };
    return map[type];
  }
  const enMap: Record<CardioType, string> = {
    treadmill_walk: 'Treadmill — Walk / Incline',
    treadmill_run: 'Treadmill — Run',
    elliptical: 'Elliptical',
    outdoor_walk: 'Outdoor Walk',
  };
  return enMap[type];
}

export function translateMealCategory(lang: AppLanguage, cat: MealCategory): string {
  if (lang === 'zh-HK') return cat;
  if (lang === 'zh-CN') {
    const map: Record<MealCategory, string> = {
      早餐: '早餐',
      午餐: '午餐',
      晚餐: '晚餐',
      零食飲品: '零食饮品',
    };
    return map[cat];
  }
  const enMap: Record<MealCategory, string> = {
    早餐: 'Breakfast',
    午餐: 'Lunch',
    晚餐: 'Dinner',
    零食飲品: 'Snacks',
  };
  return enMap[cat];
}

export function translateGoal(lang: AppLanguage, goal: TrainingGoal): string {
  if (lang === 'zh-HK') {
    const map: Record<TrainingGoal, string> = {
      recomp: '增肌減脂',
      bulk: '增肌',
      cut: '減脂',
      maintain: '維持',
    };
    return map[goal];
  }
  if (lang === 'zh-CN') {
    const map: Record<TrainingGoal, string> = {
      recomp: '增肌减脂',
      bulk: '增肌',
      cut: '减脂',
      maintain: '维持',
    };
    return map[goal];
  }
  const enMap: Record<TrainingGoal, string> = {
    recomp: 'Body Recomp',
    bulk: 'Muscle Gain',
    cut: 'Fat Loss',
    maintain: 'Maintain',
  };
  return enMap[goal];
}

export function getAiLanguageDirective(lang: AppLanguage): string {
  switch (lang) {
    case 'zh-CN':
      return '请全程使用自然流畅的简体中文回复。';
    case 'en':
      return 'Respond entirely in concise, natural English.';
    case 'zh-HK':
    default:
      return '請全程使用繁體中文（符合香港健身習慣用語，如推肩、拉背、龍門架、單邊輪流）回覆。';
  }
}
