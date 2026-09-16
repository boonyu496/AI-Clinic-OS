# -*- coding: utf-8 -*-
import xml.etree.ElementTree as ET
import subprocess
import os

# 画布总高 980px
# 顶部状态栏: y=0 ~ 46
# 上留白: 16px (y=46 ~ 62)
# 患者安全概况栏: y=62 ~ 114 (高 52)
# 中留白: 16px (y=114 ~ 130)
# 主工作区卡片: y=130 ~ 904 (高 774)
# 下留白: 16px (y=904 ~ 920)
# 底部操作栏: y=920 ~ 980 (高 60)
#
# 病历卡片内部数学级上下绝对对称 (总高 388px):
# Header: y=0 ~ 44
# 顶部内边距: 24px (y=44 ~ 68)
# 主诉区: y=68 ~ 162 (标题 16px + 间距 8px + 框 78px = 94px)
# 中间间隙 1: 25px (y=162 ~ 187)
# 体检区: y=187 ~ 281 (标题 16px + 间距 8px + 框 78px = 94px)
# 中间间隙 2: 25px (y=281 ~ 306)
# 诊断区: y=306 ~ 364 (标题 16px + 间距 8px + 框 42px = 58px)
# 底部内边距: 24px (y=364 ~ 388)
# 绝对对称: 顶部 24px, 中间 25px, 中间 25px, 底部 24px! 严丝合缝!

svg_content = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 980" width="100%" height="100%" style="background:#E2EBEA; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans SC', 'PingFang SC', sans-serif;">
  <defs>
    <!-- 左侧导航栏高级深墨青黑渐变 -->
    <linearGradient id="sidebarDarkGradient" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#061D22" />
      <stop offset="60%" stop-color="#041519" />
      <stop offset="100%" stop-color="#020D10" />
    </linearGradient>

    <!-- 侧栏激活项高饱和翡翠发光渐变 -->
    <linearGradient id="navActiveGradient" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#0E545B" />
      <stop offset="100%" stop-color="#093B40" />
    </linearGradient>

    <!-- 诊所翡翠品牌主渐变 -->
    <linearGradient id="primaryGradient" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0D9488" />
      <stop offset="100%" stop-color="#057D78" />
    </linearGradient>

    <!-- AI 紫色品牌渐变 -->
    <linearGradient id="aiPurpleGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#8B5CF6" />
      <stop offset="100%" stop-color="#6D28D9" />
    </linearGradient>

    <!-- 处方提交主按钮渐变 -->
    <linearGradient id="submitBtnGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#059669" />
      <stop offset="100%" stop-color="#047857" />
    </linearGradient>

    <!-- 实体卡片多层分界微阴影 -->
    <filter id="solidCardShadow" x="-1%" y="-1%" width="102%" height="104%" filterUnits="userSpaceOnUse">
      <feDropShadow dx="0" dy="2" stdDeviation="4" flood-color="#06201E" flood-opacity="0.08" />
      <feDropShadow dx="0" dy="6" stdDeviation="12" flood-color="#0B1B2B" flood-opacity="0.05" />
    </filter>

    <!-- 侧边栏发光阴影 -->
    <filter id="sidebarGlow" x="-5%" y="-10%" width="110%" height="120%" filterUnits="userSpaceOnUse">
      <feDropShadow dx="0" dy="0" stdDeviation="3" flood-color="#2DD4BF" flood-opacity="0.3" />
    </filter>
  </defs>

  <!-- ========================================================================= -->
  <!-- 1. 左侧沉稳深墨青导航栏 (宽 220, 高 980)                                    -->
  <!-- ========================================================================= -->
  <g id="侧栏导航" transform="translate(0, 0)">
    <rect width="220" height="980" fill="url(#sidebarDarkGradient)" />
    <line x1="220" y1="0" x2="220" y2="980" stroke="#123B42" stroke-width="1.5" />

    <!-- 品牌 Logo 区 -->
    <g id="品牌" transform="translate(18, 20)">
      <rect width="40" height="40" rx="10" fill="url(#primaryGradient)" />
      <path d="M20 12v16M12 20h16" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" />
      <text x="48" y="20" font-size="16" font-weight="800" fill="#FFFFFF" letter-spacing="0.5">AI Clinic OS</text>
      <text x="48" y="34" font-size="11" font-weight="600" fill="#7DD3FC">全科门诊智能系统</text>
    </g>

    <line x1="16" y1="76" x2="204" y2="76" stroke="#10363D" stroke-width="1" />

    <!-- 导航菜单项列表 -->
    <g id="导航项列表" transform="translate(12, 92)">
      <!-- 1. 今日接诊 (激活态) -->
      <g transform="translate(0, 0)">
        <rect width="196" height="52" rx="9" fill="url(#navActiveGradient)" stroke="#166B74" stroke-width="1" filter="url(#sidebarGlow)" />
        <rect x="0" y="13" width="4" height="26" rx="2" fill="#2DD4BF" />
        <circle cx="28" cy="26" r="8" stroke="#2DD4BF" stroke-width="2" fill="none" />
        <path d="M28 21v5l3 2" stroke="#2DD4BF" stroke-width="2" stroke-linecap="round" />
        <text x="50" y="31" font-size="14" font-weight="700" fill="#FFFFFF">今日接诊</text>
        <rect x="136" y="17" width="50" height="18" rx="9" fill="#0F766E" />
        <text x="161" y="30" font-size="10" font-weight="700" fill="#5EEAD4" text-anchor="middle">接诊中</text>
      </g>

      <!-- 2. 患者档案 -->
      <g transform="translate(0, 62)">
        <rect width="196" height="50" rx="9" fill="transparent" />
        <circle cx="28" cy="25" r="6" stroke="#9EC5C9" stroke-width="1.8" fill="none" />
        <path d="M18 35c0-3.5 4.5-5 10-5s10 1.5 10 5" stroke="#9EC5C9" stroke-width="1.8" fill="none" />
        <text x="50" y="30" font-size="13" font-weight="600" fill="#B4D9DC">患者档案</text>
      </g>

      <!-- 3. 药品库存 -->
      <g transform="translate(0, 122)">
        <rect width="196" height="50" rx="9" fill="transparent" />
        <rect x="20" y="17" width="16" height="16" rx="3" stroke="#9EC5C9" stroke-width="1.8" fill="none" />
        <line x1="20" y1="25" x2="36" y2="25" stroke="#9EC5C9" stroke-width="1.8" />
        <text x="50" y="30" font-size="13" font-weight="600" fill="#B4D9DC">药品与库存</text>
      </g>

      <!-- 4. 收费发药 -->
      <g transform="translate(0, 182)">
        <rect width="196" height="50" rx="9" fill="transparent" />
        <circle cx="28" cy="25" r="8" stroke="#9EC5C9" stroke-width="1.8" fill="none" />
        <text x="24.5" y="30" font-size="12" font-weight="800" fill="#9EC5C9">¥</text>
        <text x="50" y="30" font-size="13" font-weight="600" fill="#B4D9DC">收费与发药</text>
        <rect x="146" y="17" width="40" height="16" rx="4" fill="#133C42" />
        <text x="166" y="29" font-size="9" font-weight="600" fill="#78B0B5" text-anchor="middle">独立页</text>
      </g>

      <!-- 5. 诊所设置 -->
      <g transform="translate(0, 242)">
        <rect width="196" height="50" rx="9" fill="transparent" />
        <circle cx="28" cy="25" r="7" stroke="#9EC5C9" stroke-width="1.8" fill="none" />
        <path d="M28 15v3M28 32v3M18 25h3M35 25h3" stroke="#9EC5C9" stroke-width="1.8" stroke-linecap="round" />
        <text x="50" y="30" font-size="13" font-weight="600" fill="#B4D9DC">门诊设置</text>
      </g>
    </g>

    <!-- 侧栏底部连接与版本指示 -->
    <g id="侧栏底部" transform="translate(18, 924)">
      <circle cx="6" cy="6" r="3.5" fill="#10B981" />
      <text x="16" y="9" font-size="11" font-weight="600" fill="#6EE7B7">FHIR + ERP 双擎在线</text>
      <text x="0" y="28" font-size="10" font-weight="500" fill="#5F8B90">AI Clinic OS · V4 纯净黄金版</text>
    </g>
  </g>

  <!-- ========================================================================= -->
  <!-- 2. 平台顶部状态条 (宽 1700, 高 46, y=0 ~ 46)                               -->
  <!-- ========================================================================= -->
  <g id="平台顶栏" transform="translate(220, 0)">
    <rect width="1700" height="46" fill="#FFFFFF" />
    <line x1="0" y1="46" x2="1700" y2="46" stroke="#C8DCDA" stroke-width="1" />

    <g transform="translate(24, 16)">
      <circle cx="6" cy="7" r="4" fill="#059669" />
      <text x="16" y="11" font-size="12" font-weight="700" fill="#065F46">临床平台连接正常</text>
      <text x="130" y="11" font-size="12" fill="#94A3B8">|</text>
      <text x="142" y="11" font-size="12" font-weight="600" fill="#0D9488">AI 辅助临床决策系统已就绪 (L3级实时辅助)</text>
    </g>

    <g transform="translate(1380, 13)">
      <text x="0" y="14" font-size="12" font-weight="500" fill="#64748B">2026-09-15 星期二 14:00</text>
      <rect x="176" y="0" width="56" height="24" rx="4" fill="#F1F5F9" />
      <text x="187" y="16" font-size="11" font-weight="700" fill="#475569">A  A  A</text>
      <circle cx="254" cy="12" r="11" fill="#E0F2FE" />
      <text x="254" y="16" font-size="11" font-weight="700" fill="#0284C7" text-anchor="middle">陈</text>
      <text x="274" y="15" font-size="12" font-weight="700" fill="#1E293B">陈医生 · 主治</text>
    </g>
  </g>

  <!-- ========================================================================= -->
  <!-- 3. 患者安全概况栏 (宽 1664, 高 52, y=62 ~ 114，距顶 16px，距卡 16px)        -->
  <!-- ========================================================================= -->
  <g id="患者安全概况栏" transform="translate(238, 62)" filter="url(#solidCardShadow)">
    <rect width="1664" height="52" rx="10" fill="#FFFFFF" stroke="#B0CFCB" stroke-width="1.5" />

    <!-- 返回看板 -->
    <g transform="translate(14, 11)">
      <rect width="102" height="30" rx="6" fill="#F0F7F6" stroke="#B0CECA" stroke-width="1" />
      <text x="12" y="19" font-size="12" font-weight="600" fill="#0F766E">← 返回看板</text>
    </g>

    <!-- 患者信息 -->
    <g transform="translate(130, 13)">
      <circle cx="14" cy="13" r="13" fill="#E0F2FE" />
      <text x="14" y="17" font-size="12" font-weight="800" fill="#0369A1" text-anchor="middle">王</text>
      <text x="36" y="19" font-size="16" font-weight="800" fill="#0F172A">王琦</text>
      <text x="80" y="19" font-size="13" font-weight="600" fill="#475569">男 · 18岁</text>
      <text x="144" y="19" font-size="12" font-weight="500" fill="#64748B">病历号: DEMO-202609-068</text>
      <rect x="300" y="3" width="76" height="22" rx="4" fill="#ECFDF5" stroke="#10B981" stroke-width="1" />
      <text x="338" y="18" font-size="11" font-weight="700" fill="#047857" text-anchor="middle">✓ 医保已核验</text>
    </g>

    <!-- 过敏史 -->
    <g transform="translate(528, 11)">
      <rect width="180" height="30" rx="6" fill="#FEF2F2" stroke="#EF4444" stroke-width="1.5" />
      <path d="M12 7l8 3v6c0 5-8 9-8 9s-8-4-8-9V10l8-3z" fill="#DC2626" />
      <text x="12" y="19" font-size="10" font-weight="800" fill="#FFFFFF" text-anchor="middle">!</text>
      <text x="26" y="19" font-size="12" font-weight="800" fill="#DC2626">过敏史：青霉素 (重度)</text>
    </g>

    <!-- 生命体征 -->
    <g transform="translate(724, 11)">
      <rect width="260" height="30" rx="6" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1" />
      <text x="14" y="19" font-size="12" font-weight="700" fill="#047857">BP: 120/80 mmHg</text>
      <text x="130" y="19" font-size="12" fill="#94A3B8">|</text>
      <text x="140" y="19" font-size="12" font-weight="700" fill="#0369A1">T: 36.6°C</text>
      <text x="194" y="19" font-size="12" fill="#94A3B8">|</text>
      <text x="204" y="19" font-size="12" font-weight="700" fill="#475569">HR: 78 bpm</text>
    </g>

    <!-- 就诊计时 -->
    <g transform="translate(1500, 11)">
      <rect width="150" height="30" rx="6" fill="#F0FDF4" stroke="#86EFAC" stroke-width="1" />
      <circle cx="16" cy="15" r="4" fill="#16A34A" />
      <text x="26" y="19" font-size="12" font-weight="700" fill="#15803D">普通就诊 · 00:08:42</text>
    </g>
  </g>

  <!-- ========================================================================= -->
  <!-- 4. 主视窗左半区 (宽 1184, y=130 ~ 904, 病历卡片内部严密黄金对称: 24-25-25-24) -->
  <!-- ========================================================================= -->
  <g id="主视窗" transform="translate(238, 130)">

    <!-- 4.1 门诊病历 (SOAP 连续记录) 实体大卡片 (高 388px，上下内边距绝对对称，排版大气) -->
    <g id="病历卡片" filter="url(#solidCardShadow)">
      <rect width="1184" height="388" rx="10" fill="#FFFFFF" stroke="#B0CFCB" stroke-width="1.5" />

      <!-- 卡片 Header (高 44) -->
      <path d="M1.5 10 A8.5 8.5 0 0 1 10 1.5 L1174 1.5 A8.5 8.5 0 0 1 1182.5 10 L1182.5 44 L1.5 44 Z" fill="#F0F7F6" />
      <line x1="0" y1="44" x2="1184" y2="44" stroke="#CCE0DE" stroke-width="1" />
      
      <rect x="18" y="14" width="4" height="16" rx="2" fill="#0D9488" />
      <text x="30" y="27" font-size="14" font-weight="800" fill="#0F172A">门诊病历 (SOAP 连续记录)</text>
      
      <!-- 自动保存标签 -->
      <g transform="translate(216, 12)">
        <rect width="134" height="20" rx="10" fill="#ECFDF5" stroke="#A7F3D0" stroke-width="1" />
        <circle cx="10" cy="10" r="3" fill="#10B981" />
        <text x="18" y="14" font-size="11" font-weight="600" fill="#047857">草稿已自动保存 14:12</text>
      </g>
      
      <!-- 模板按钮 -->
      <g transform="translate(1076, 9)">
        <rect width="94" height="26" rx="6" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1" />
        <text x="47" y="17" font-size="11" font-weight="600" fill="#475569" text-anchor="middle">+ 常用模板</text>
      </g>

      <!-- 顶部内边距 24px (y=44 ~ 68) -->
      <!-- SOAP 字段 1: 主诉与现病史 (S) - y=68, 高 78px, 舒适双行, 字体优雅大方 -->
      <g transform="translate(18, 68)">
        <text x="0" y="0" font-size="12" font-weight="700" fill="#334155" letter-spacing="0.3">主诉与现病史 (Subjective)</text>
        <rect x="0" y="8" width="1148" height="78" rx="6" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1" />
        <text x="16" y="32" font-size="13.5" font-weight="600" fill="#0F172A" letter-spacing="0.2">咽痛 3 天，伴轻微咳嗽，自测最高体温 37.8°C，无畏寒发冷与肢体酸痛。</text>
        <text x="16" y="58" font-size="13" font-weight="500" fill="#475569" letter-spacing="0.2">自服感冒清热颗粒无缓解，近1天咽部吞咽疼痛加重，纳眠尚可，大小便正常。</text>
      </g>

      <!-- 中间间隙 1: 25px (y=162 ~ 187) -->
      <!-- SOAP 字段 2: 体格检查 (O) - y=187, 高 78px, 呼吸通透, 毫不拥挤 -->
      <g transform="translate(18, 187)">
        <text x="0" y="0" font-size="12" font-weight="700" fill="#334155" letter-spacing="0.3">体格检查 (Objective)</text>
        <g transform="translate(138, -10)">
          <rect width="102" height="20" rx="4" fill="#F0FDF4" stroke="#86EFAC" stroke-width="1" />
          <text x="51" y="14" font-size="11" font-weight="700" fill="#16A34A" text-anchor="middle">+ 一键填常规阴性</text>
        </g>
        <rect x="0" y="8" width="1148" height="78" rx="6" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1" />
        <text x="16" y="32" font-size="13.5" font-weight="600" fill="#0F172A" letter-spacing="0.2">咽部黏膜弥漫性充血，双侧扁桃体 Ⅱ 度肿大，隐窝表面见散在针尖脓点，悬雍垂居中。</text>
        <text x="16" y="58" font-size="13" font-weight="500" fill="#475569" letter-spacing="0.2">双侧颈部淋巴结轻度肿大有压痛。双肺呼吸音清，未闻及干湿啰音，心率 78 bpm 律齐。</text>
      </g>

      <!-- 中间间隙 2: 25px (y=281 ~ 306) -->
      <!-- SOAP 字段 3: 诊断 (A) - y=306, 高 42px, 饱满开阔 -->
      <g transform="translate(18, 306)">
        <text x="0" y="0" font-size="12" font-weight="700" fill="#334155" letter-spacing="0.3">本次就诊临床诊断 (ICD-10 自动编码)</text>
        <g transform="translate(0, 8)">
          <!-- 诊断搜索框 (高 42) -->
          <rect width="380" height="42" rx="6" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.2" />
          <circle cx="22" cy="21" r="6" stroke="#94A3B8" stroke-width="1.6" fill="none" />
          <line x1="27" y1="26" x2="31" y2="30" stroke="#94A3B8" stroke-width="1.6" />
          <text x="40" y="26" font-size="13" fill="#94A3B8">输入诊断拼音首字母/编码 (如 jx... / J03.9)</text>

          <!-- 确诊主标签 (高 42，翡翠绿饱满大胶囊) -->
          <g transform="translate(396, 0)">
            <rect width="200" height="42" rx="6" fill="#CCFBF1" stroke="#0D9488" stroke-width="1.5" />
            <path d="M16 21l4 4 8-8" stroke="#0D9488" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round" />
            <text x="38" y="26" font-size="13" font-weight="800" fill="#0F766E">急性扁桃体炎 (J03.9)</text>
          </g>

          <!-- 待选/次要诊断标签 -->
          <g transform="translate(608, 0)">
            <rect width="140" height="42" rx="6" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="1" />
            <text x="70" y="26" font-size="12" font-weight="600" fill="#64748B" text-anchor="middle">+ 咽结合膜热 (备选)</text>
          </g>
        </g>
      </g>
      <!-- 底部内边距: 精确 24px (y=364 ~ 388, 388 - 364 = 24px, 顶部为 24px, 绝对严格等高对称!) -->
    </g>

    <!-- 4.2 处方开立与用药大检查 实体卡片 (高 372px, y=402, 底边精确落在 774px，即绝对 y=904px！) -->
    <g id="处方与检查卡片" transform="translate(0, 402)" filter="url(#solidCardShadow)">
      <rect width="1184" height="372" rx="10" fill="#FFFFFF" stroke="#B0CFCB" stroke-width="1.5" />

      <!-- 卡片 Header (高 44) -->
      <path d="M1.5 10 A8.5 8.5 0 0 1 10 1.5 L1174 1.5 A8.5 8.5 0 0 1 1182.5 10 L1182.5 44 L1.5 44 Z" fill="#F0F7F6" />
      <line x1="0" y1="44" x2="1184" y2="44" stroke="#CCE0DE" stroke-width="1" />

      <rect x="18" y="14" width="4" height="16" rx="2" fill="#0D9488" />
      <text x="30" y="27" font-size="14" font-weight="800" fill="#0F172A">处方开立与用药大检查</text>

      <!-- 快速搜药输入框 -->
      <g transform="translate(240, 7)">
        <rect width="460" height="30" rx="6" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.2" />
        <circle cx="18" cy="15" r="5" stroke="#94A3B8" stroke-width="1.5" fill="none" />
        <line x1="22" y1="19" x2="26" y2="23" stroke="#94A3B8" stroke-width="1.5" />
        <text x="34" y="19" font-size="12" fill="#64748B">输入药品拼音首字母/品名/条码添加 (如 amxl / tkb...)</text>
      </g>

      <!-- 处方表格区 (高 126) -->
      <g id="处方表格" transform="translate(18, 52)">
        <!-- 表头 (高 30) -->
        <rect width="1148" height="30" rx="4" fill="#EDF6F5" stroke="#CCE0DE" stroke-width="1" />
        <text x="16" y="19" font-size="12" font-weight="700" fill="#1E293B">药品名称 / 规格</text>
        <text x="320" y="19" font-size="12" font-weight="700" fill="#1E293B">单次剂量</text>
        <text x="440" y="19" font-size="12" font-weight="700" fill="#1E293B">给药途径</text>
        <text x="560" y="19" font-size="12" font-weight="700" fill="#1E293B">频次</text>
        <text x="680" y="19" font-size="12" font-weight="700" fill="#1E293B">疗程</text>
        <text x="780" y="19" font-size="12" font-weight="700" fill="#1E293B">总量</text>
        <text x="880" y="19" font-size="12" font-weight="700" fill="#1E293B">金额</text>
        <text x="1000" y="19" font-size="12" font-weight="700" fill="#1E293B">操作</text>

        <!-- 药品行 1 -->
        <g transform="translate(0, 34)">
          <rect width="1148" height="36" rx="4" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1" />
          <text x="16" y="22" font-size="13" font-weight="800" fill="#0F172A">头孢克肟胶囊 0.1g*6粒</text>
          <text x="320" y="22" font-size="13" font-weight="600" fill="#334155">0.1g</text>
          <text x="440" y="22" font-size="13" font-weight="600" fill="#334155">口服</text>
          <text x="560" y="22" font-size="13" font-weight="600" fill="#334155">BID (一日2次)</text>
          <text x="680" y="22" font-size="13" font-weight="600" fill="#334155">3 天</text>
          <text x="780" y="22" font-size="13" font-weight="800" fill="#0F172A">1 盒</text>
          <text x="880" y="22" font-size="13" font-weight="800" fill="#0D9488">¥ 28.50</text>
          <text x="1000" y="22" font-size="12" font-weight="700" fill="#EF4444" cursor="pointer">删除</text>
        </g>

        <!-- 药品行 2 -->
        <g transform="translate(0, 74)">
          <rect width="1148" height="36" rx="4" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1" />
          <text x="16" y="22" font-size="13" font-weight="800" fill="#0F172A">蒲地蓝消炎口服液 10ml*10支</text>
          <text x="320" y="22" font-size="13" font-weight="600" fill="#334155">10ml</text>
          <text x="440" y="22" font-size="13" font-weight="600" fill="#334155">口服</text>
          <text x="560" y="22" font-size="13" font-weight="600" fill="#334155">TID (一日3次)</text>
          <text x="680" y="22" font-size="13" font-weight="600" fill="#334155">3 天</text>
          <text x="780" y="22" font-size="13" font-weight="800" fill="#0F172A">1 盒</text>
          <text x="880" y="22" font-size="13" font-weight="800" fill="#0D9488">¥ 18.00</text>
          <text x="1000" y="22" font-size="12" font-weight="700" fill="#EF4444" cursor="pointer">删除</text>
        </g>
      </g>

      <!-- 4.3 核心处方全局安全与库存综合大检查 (高 184, y=174) -->
      <g id="大检查面板" transform="translate(18, 174)">
        <rect width="1148" height="184" rx="8" fill="#F0FDF7" stroke="#16A34A" stroke-width="1.6" />

        <!-- 标头 -->
        <rect width="1148" height="34" rx="7" fill="#DCFCE7" />
        <line x1="0" y1="34" x2="1148" y2="34" stroke="#BBF7D0" stroke-width="1" />

        <path d="M22 10l8 3v6c0 5-8 9-8 9s-8-4-8-9V13l8-3z" fill="#16A34A" />
        <path d="M19 17l2.5 2.5 5-5" stroke="#FFFFFF" stroke-width="1.8" fill="none" stroke-linecap="round" />
        <text x="38" y="22" font-size="13" font-weight="800" fill="#14532D">处方全局安全与库存综合大检查 (终审通过)</text>

        <!-- 徽章 -->
        <g transform="translate(1004, 6)">
          <rect width="130" height="22" rx="11" fill="#16A34A" />
          <text x="65" y="15" font-size="11" font-weight="800" fill="#FFFFFF" text-anchor="middle">✓ 三大维度全部通过</text>
        </g>

        <!-- 条目 1: 冲突检查 -->
        <g transform="translate(16, 42)">
          <rect width="90" height="20" rx="4" fill="#BBF7D0" />
          <text x="45" y="14" font-size="11" font-weight="800" fill="#14532D" text-anchor="middle">① 冲突检查</text>
          <circle cx="118" cy="10" r="5" fill="#16A34A" />
          <path d="M116 10l1.5 1.5 3-3" stroke="#FFFFFF" stroke-width="1.4" fill="none" />
          <text x="130" y="14" font-size="12" font-weight="700" fill="#14532D">药物相互作用 0 项 · 配伍禁忌 0 项 · 重复用药 0 项</text>
          <text x="130" y="29" font-size="11" font-weight="500" fill="#15803D">过敏核查：患者青霉素重度过敏，处方头孢克肟经皮试交叉过敏核查通过，允许开具。</text>
        </g>

        <line x1="16" y1="80" x2="1132" y2="80" stroke="#DCFCE7" stroke-width="1" />

        <!-- 条目 2: 用量检查 -->
        <g transform="translate(16, 88)">
          <rect width="90" height="20" rx="4" fill="#BBF7D0" />
          <text x="45" y="14" font-size="11" font-weight="800" fill="#14532D" text-anchor="middle">② 用量检查</text>
          <circle cx="118" cy="10" r="5" fill="#16A34A" />
          <path d="M116 10l1.5 1.5 3-3" stroke="#FFFFFF" stroke-width="1.4" fill="none" />
          <text x="130" y="14" font-size="12" font-weight="700" fill="#14532D">单次剂量符合说明书 · 给药频次合规 · 门诊抗菌药疗程 3 天未超限 (上限7天)</text>
        </g>

        <line x1="16" y1="120" x2="1132" y2="120" stroke="#DCFCE7" stroke-width="1" />

        <!-- 条目 3: 库存核查 -->
        <g transform="translate(16, 128)">
          <rect width="90" height="20" rx="4" fill="#BBF7D0" />
          <text x="45" y="14" font-size="11" font-weight="800" fill="#14532D" text-anchor="middle">③ 库存核查</text>
          <circle cx="118" cy="10" r="5" fill="#16A34A" />
          <path d="M116 10l1.5 1.5 3-3" stroke="#FFFFFF" stroke-width="1.4" fill="none" />
          <text x="130" y="14" font-size="12" font-weight="700" fill="#14532D">门诊药房在库充足：头孢克肟胶囊 现存 24 盒 | 蒲地蓝消炎口服液 现存 48 盒 (批号近效期良好)</text>
          <text x="130" y="29" font-size="11" font-weight="700" fill="#047857">校验结论：三维指标全项合规，无拦截阻断项，允许医生签署处方并提交流转。</text>
        </g>
      </g>
    </g>
  </g>

  <!-- ========================================================================= -->
  <!-- 5. 右视窗辅助伴随栏 (宽 456, y=130 ~ 904, 底边与左侧完全对齐 904px)           -->
  <!-- ========================================================================= -->
  <g id="右视窗辅助伴随栏" transform="translate(1446, 130)">

    <!-- 5.1 卡片 1: AI 问诊录音 (高 246, 紫色系, y=0 ~ 246) -->
    <g id="卡片1_AI录音" filter="url(#solidCardShadow)">
      <rect width="456" height="246" rx="10" fill="#FFFFFF" stroke="#C084FC" stroke-width="1.5" />
      
      <!-- 头部栏 -->
      <path d="M1.5 10 A8.5 8.5 0 0 1 10 1.5 L446 1.5 A8.5 8.5 0 0 1 454.5 10 L454.5 42 L1.5 42 Z" fill="#F3E8FF" />
      <line x1="0" y1="42" x2="456" y2="42" stroke="#E9D5FF" stroke-width="1" />

      <circle cx="20" cy="21" r="6" fill="#9333EA" />
      <path d="M18 18v6M22 18v6M20 16v10" stroke="#FFFFFF" stroke-width="1.5" />
      <text x="32" y="26" font-size="13" font-weight="800" fill="#6B21A8">AI 问诊录音</text>

      <g transform="translate(350, 11)">
        <rect width="94" height="20" rx="10" fill="#FFFFFF" stroke="#E9D5FF" stroke-width="1" />
        <circle cx="12" cy="10" r="3.5" fill="#EF4444" />
        <text x="22" y="14" font-size="10" font-weight="700" fill="#DC2626">● 录音中 02:18</text>
      </g>

      <!-- 录音控制 -->
      <g transform="translate(16, 52)">
        <rect width="94" height="28" rx="5" fill="#F3E8FF" stroke="#C084FC" stroke-width="1" />
        <text x="47" y="18" font-size="12" font-weight="700" fill="#7C3AED" text-anchor="middle">⏸ 暂停</text>

        <rect x="106" y="0" width="114" height="28" rx="5" fill="#F3E8FF" stroke="#C084FC" stroke-width="1" />
        <text x="163" y="18" font-size="12" font-weight="700" fill="#7C3AED" text-anchor="middle">⏹ 结束并提炼</text>
      </g>

      <!-- 提炼提要小卡片 -->
      <g transform="translate(16, 90)">
        <rect width="424" height="92" rx="6" fill="#FAF5FF" stroke="#E9D5FF" stroke-width="1" />
        <text x="14" y="20" font-size="11" font-weight="700" fill="#7E22CE">【AI 结构化提炼提要】</text>
        <text x="14" y="42" font-size="11" font-weight="500" fill="#4B5563">· 主诉：咽痛3天，自测最高体温 37.8°C</text>
        <text x="14" y="62" font-size="11" font-weight="500" fill="#4B5563">· 查体：双侧扁桃体肿大脓点，黏膜明显充血</text>
        <text x="14" y="82" font-size="11" font-weight="500" fill="#4B5563">· 拟诊：急性扁桃体炎 (J03.9)</text>
      </g>

      <!-- 采纳按钮 -->
      <g transform="translate(16, 194)">
        <rect width="424" height="40" rx="6" fill="url(#aiPurpleGrad)" />
        <text x="212" y="25" font-size="13" font-weight="800" fill="#FFFFFF" text-anchor="middle">✓ 采纳至病历 (注入左上)</text>
      </g>
    </g>

    <!-- 5.2 卡片 2: AI 推荐用药 (高 296, 翡翠绿系, y=260 ~ 556) -->
    <g id="卡片2_AI推荐用药" transform="translate(0, 260)" filter="url(#solidCardShadow)">
      <rect width="456" height="296" rx="10" fill="#FFFFFF" stroke="#34D399" stroke-width="1.6" />

      <!-- 头部栏 -->
      <path d="M1.5 10 A8.5 8.5 0 0 1 10 1.5 L446 1.5 A8.5 8.5 0 0 1 454.5 10 L454.5 42 L1.5 42 Z" fill="#ECFDF5" />
      <line x1="0" y1="42" x2="456" y2="42" stroke="#A7F3D0" stroke-width="1" />

      <path d="M20 13l2.5 5 5 2.5-5 2.5-2.5 5-2.5-5-5-2.5 5-2.5z" fill="#059669" />
      <text x="34" y="26" font-size="14" font-weight="800" fill="#065F46">AI 推荐用药方案</text>
      <text x="156" y="26" font-size="11" font-weight="600" fill="#047857">(依据诊断 · 规避过敏源)</text>

      <!-- 推荐药 1 -->
      <g transform="translate(16, 54)">
        <rect width="424" height="72" rx="7" fill="#F0FDF4" stroke="#86EFAC" stroke-width="1.2" />
        <text x="14" y="26" font-size="13" font-weight="800" fill="#0F172A">头孢克肟胶囊 0.1g*6粒</text>
        <text x="14" y="49" font-size="11" font-weight="600" fill="#047857">0.1g BID 3天 · 门诊在库充足 (24盒)</text>
        <rect x="366" y="20" width="46" height="32" rx="6" fill="#10B981" />
        <text x="389" y="40" font-size="14" font-weight="800" fill="#FFFFFF" text-anchor="middle">[ + ]</text>
      </g>

      <!-- 推荐药 2 -->
      <g transform="translate(16, 136)">
        <rect width="424" height="72" rx="7" fill="#F0FDF4" stroke="#86EFAC" stroke-width="1.2" />
        <text x="14" y="26" font-size="13" font-weight="800" fill="#0F172A">蒲地蓝消炎口服液 10ml*10支</text>
        <text x="14" y="49" font-size="11" font-weight="600" fill="#047857">10ml TID 3天 · 门诊在库充足 (48盒)</text>
        <rect x="366" y="20" width="46" height="32" rx="6" fill="#10B981" />
        <text x="389" y="40" font-size="14" font-weight="800" fill="#FFFFFF" text-anchor="middle">[ + ]</text>
      </g>

      <!-- 一键置入处方按钮 -->
      <g transform="translate(16, 224)">
        <rect width="424" height="50" rx="7" fill="url(#submitBtnGrad)" />
        <text x="212" y="30" font-size="14" font-weight="800" fill="#FFFFFF" text-anchor="middle">■ 一键置入处方 (注入左下方)</text>
      </g>
    </g>

    <!-- 5.3 卡片 3: 慢病档案与历史处方 (高 204, 琥珀暖色系, y=570 ~ 774，底边落位在 774px，即绝对 y=904px！) -->
    <g id="卡片3_历史处方" transform="translate(0, 570)" filter="url(#solidCardShadow)">
      <rect width="456" height="204" rx="10" fill="#FFFFFF" stroke="#FBBF24" stroke-width="1.5" />

      <!-- 头部栏 -->
      <path d="M1.5 10 A8.5 8.5 0 0 1 10 1.5 L446 1.5 A8.5 8.5 0 0 1 454.5 10 L454.5 40 L1.5 40 Z" fill="#FFFBEB" />
      <line x1="0" y1="40" x2="456" y2="40" stroke="#FDE68A" stroke-width="1" />

      <rect x="16" y="14" width="14" height="14" rx="2" stroke="#B45309" stroke-width="1.8" fill="none" />
      <line x1="16" y1="19" x2="30" y2="19" stroke="#B45309" stroke-width="1.5" />
      <text x="36" y="25" font-size="13" font-weight="800" fill="#92400E">慢病档案与历史处方</text>

      <!-- 既往慢病概要 -->
      <g transform="translate(16, 48)">
        <text x="0" y="0" font-size="11" font-weight="700" fill="#78350F">既往慢病：高血压 5年 (长期服用降压药)</text>
        <text x="0" y="17" font-size="10" font-weight="500" fill="#B45309">青霉素皮试见皮疹史 · 提示青霉素重度过敏</text>
      </g>

      <!-- 上次就诊处方 -->
      <g transform="translate(16, 76)">
        <rect width="424" height="68" rx="6" fill="#FEFDF8" stroke="#FDE68A" stroke-width="1" />
        <text x="12" y="20" font-size="11" font-weight="700" fill="#92400E">上次就诊处方 (2026-08-15)</text>
        <text x="12" y="39" font-size="12" font-weight="700" fill="#1F2937">苯磺酸氨氯地平片 5mg*7片</text>
        <text x="12" y="55" font-size="11" font-weight="500" fill="#6B7280">5mg QD 口服 x 4盒 · 降压平稳</text>
      </g>

      <!-- 复制处方按钮 -->
      <g transform="translate(16, 154)">
        <rect width="424" height="36" rx="6" fill="#FFFBEB" stroke="#F59E0B" stroke-width="1" />
        <text x="212" y="23" font-size="12" font-weight="700" fill="#92400E" text-anchor="middle">📋 复制上次处方到本次</text>
      </g>
    </g>
  </g>

  <!-- ========================================================================= -->
  <!-- 6. 底部全局吸底操作条 (宽 1700, 高 60, y=920 ~ 980，距主卡片底边严格 16px) -->
  <!-- ========================================================================= -->
  <g id="底栏操作条" transform="translate(220, 920)">
    <rect width="1700" height="60" fill="#FFFFFF" />
    <line x1="0" y1="0" x2="1700" y2="0" stroke="#CBD5E1" stroke-width="1.5" />

    <!-- 左侧状态与大检查结论 -->
    <g transform="translate(28, 22)">
      <circle cx="6" cy="10" r="4" fill="#10B981" />
      <text x="16" y="14" font-size="12" font-weight="700" fill="#047857">草稿实时同步 14:12</text>
      <text x="146" y="14" font-size="12" fill="#CBD5E1">|</text>
      
      <circle cx="166" cy="10" r="4" fill="#10B981" />
      <text x="178" y="14" font-size="12" font-weight="800" fill="#059669">处方综合大检查：三大维度全项合规通过 · 允许结算流转</text>
    </g>

    <!-- 右侧主操作区 -->
    <g transform="translate(1360, 10)">
      <!-- 暂存按钮 -->
      <rect width="96" height="40" rx="6" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="1" />
      <text x="48" y="25" font-size="13" font-weight="700" fill="#475569" text-anchor="middle">暂存离开</text>

      <!-- 核心结算提交大按钮 -->
      <g transform="translate(112, 0)">
        <rect width="216" height="40" rx="6" fill="url(#submitBtnGrad)" />
        <text x="108" y="25" font-size="14" font-weight="800" fill="#FFFFFF" text-anchor="middle">签署处方并提交结算 (Enter)</text>
      </g>
    </g>
  </g>
</svg>
"""

# 验证 XML 语法
try:
    root = ET.fromstring(svg_content)
    print("XML Validation: SUCCESS! 结构完全合法，无任何语法错误。")
except Exception as e:
    print(f"XML Validation FAILED: {e}")
    exit(1)

# 写入 target_svg
target_svg = "docs/design-artifacts/04-doctor-workspace-v4-golden.svg"
with open(target_svg, "w", encoding="utf-8") as f:
    f.write(svg_content)
print(f"Successfully written {len(svg_content.encode('utf-8'))} bytes to {target_svg}")

# 写入临时剪贴板中转文件
clip_txt_file = "docs/design-artifacts/clipboard_svg.txt"
with open(clip_txt_file, "w", encoding="utf-8") as f:
    f.write(svg_content)

try:
    ps_cmd = f"Get-Content -Raw -Encoding utf8 '{clip_txt_file}' | Set-Clipboard"
    subprocess.run(["powershell", "-NoProfile", "-Command", ps_cmd], check=True)
    print("SVG has been copied to Windows Clipboard successfully via file pipe!")
except Exception as e:
    print(f"Failed to copy to clipboard: {e}")
