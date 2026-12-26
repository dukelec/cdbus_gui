/*
 * Copyright (c) 2019, Kudo, Inc.
 * All rights reserved.
 *
 * Author: Duke Fong <d@d-l.io>
 */

let trans_zh_tw = {
    // nav
    'Move up': '上移',
    'Move down': '下移',
    'Fold': '摺疊',
    'Keep in the top bar': '固定到頂欄',
    'Take out of the top bar': '從頂欄移除',
    'Language': '語言',
    'Auto': '自動',
    
    // index
    'Index': '首頁',
    'Serial': '串口',
    'Refresh': '刷新',
    'Open': '打開',
    'Close': '關閉',
    'Current': '當前',
    
    'Available': '可用',
    
    'Devices': '設備',
    'Set': '設置',
    
    'Scroll end': '滾動到最後',
    'Max Len': '最大長度',
    'Clear': '清除',
    'Prev': '上一個',
    'Next': '下一個',
    
    'Online': '在綫',
    'Offline': '離線',
    'Connecting...': '連接中...',
    'Record': '記錄',
    'Recording': '記錄中',
    'Not recording': '未記錄',
    'packets': '個包',
    'marks': '個標記',
    'last': '上次',
    'Every frame on the bus goes into records/*.pcapng; Enter in any Logs window puts a mark into it. Open the file in Wireshark with the wireshark/cdbus.lua of cdbus_tools.':
        '總線上的每一幀都會寫入 records/*.pcapng；在任一日誌窗口按回車會在記錄中插入一個標記。用 Wireshark 載入 cdbus_tools 裡的 wireshark/cdbus.lua 後即可打開該檔案。',
    'Replay': '回放',
    'Load': '載入',
    'Play to': '播放到',
    'at once': '瞬間',
    'Play': '播放',
    'Pause': '暫停',
    'Rewind': '回到開頭',
    'No file loaded': '未載入檔案',
    'addresses': '地址',
    'page open': '頁面已打開',
    'no page open': '頁面未打開',
    'Set Play to this time': '將「播放到」設為此時刻',
    'Open the pages of the devices first, then play: the index log gets every device, each device page its own log and waveforms, and the registers as they were at the time played to. Play on for a later time, or Rewind and play again for an earlier one.': '先打開各設備的頁面再播放：首頁日誌匯總全部設備，每個設備頁面得到自己的日誌和波形，暫存器顯示為播放到該時刻時的值。要看更晚的時刻就繼續播放，要看更早的時刻就回到開頭再播放。',
    'Open Window': '打開頁面',
    
    // ctrl
    'Device': '設備',
    'Regs': '寄存器',
    'Read Info': '讀設備信息',
    'Read All': '讀取全部',
    'Write All': '寫入全部',
    
    'Read per': '讀取頻率',
    'Highlight Non-Default': '突顯非預設值',
    'No other register group set to choose': '沒有其他可選的寄存器分組',
    
    'Button Edit': '按鍵編輯',
    'Group': '合併組',
    'Ungroup': '取消組',
    'Enable': '使能',
    'Disable': '禁用',
    'Show': '顯示',
    'Hide': '隱藏',
    'Show Hidden': '顯示隱藏的',
    'Select All': '選擇全部',
    'Load Default': '加載預設',
    'Update Config File': '更新配置文件',
    
    'Device Info': '設備信息',
    'Depth': '深度',
    'Realtime': '實時',
    'Re-Calc': '更新計算',
    'Channels': '通道',
    'Formulas': '公式',
    'Overlays': '疊加項',
    '// _d[1] is the first channel, _d[0] the x axis, at(-1) its newest sample':
        '// _d[1] 是第一個通道，_d[0] 是 X 軸，at(-1) 取該通道最新的一個點',
    '// indent to carry one formula on to the next line': '// 縮進表示同一條公式續行',
    '// base is a reg name or an address, ofs and len are bytes':
        '// 基址可以是寄存器名或地址，偏移和長度的單位是字節',
    '// commas in fmt cover several values: pid_dbg[0], pid_dbg[1] ...':
        '// 類型帶逗號表示一段裡有多個值：pid_dbg[0]、pid_dbg[1] 各是一個通道',
    'Apply': '應用',
    'Slots': '條目',
    'modified': '已修改',
    'one per line, the first is the x axis': '每行一個，第一行是 X 軸',
    'one per line, "name": expression': '每行一個，格式 "名稱": 表達式',
    
    'Reboot': '重啟',
    'Flash': '燒錄',
    'Enter': '進入',
    'Flash Only': '僅燒錄',
    
    'No Check': '不檢查',
    'Read Back Check': '回讀檢查',
    'Read CRC Check': '讀 CRC 檢查',
    
    'Start': '開始',
    'Stop': '停止',
    'Browse': '瀏覽',
    'Progress': '進度',
    
    'Export': '導出',
    'Import': '導入',
    'Export Data': '導出數據',
    'Import Data': '導入數據',
    'Export CSV': '導出 CSV',
    'Series': '曲線',
    'Range': '範圍',
    'Step': '抽取間隔',
    'Significant digits': '有效位數',
    'Rows': '行數',
    'Columns': '列數',
    'No data': '無數據',
    
    'Serial disconnected': '串口斷開連接',
    'Device thread dead, please re-open': '串口線程已退出，請重新打開',
    '(input differs, close and re-open to apply)': '（輸入框與當前不一致，需關閉後重新打開才生效）',
    'Serial port already opened, please close it first, then open again to apply new settings.': '串口已打開，請先關閉再打開，新設置才會生效。',
    'A page for device address %s is already opened in another window, only one page per device address is allowed.': '設備地址 %s 的頁面已在其他窗口打開中，同一設備地址只能打開一個頁面。',
    'The index page is already opened in another window, only one index page is allowed.': '首頁已在其他窗口打開中，首頁只能打開一個。',
    'Close this window and use the existing one. (If the existing one was just closed, wait a few seconds and reload.)': '請關閉本窗口，使用已打開的窗口。（如果已打開的窗口剛剛關閉，請等幾秒後刷新本頁。）',
    'WebSocket disconnected': 'WebSocket 已斷開',
    'The backend may have exited or the connection was lost, please check the backend log and reload the page.': '後台程序可能已退出或連接已斷開，請檢查後台日誌後刷新頁面。',
    'No reply from backend, please check the backend log and reload the page.': '後台程序無回覆，請檢查後台日誌後刷新頁面。',
    'Reply timeout, please Refresh again. If it persists, check the backend log.': '回覆超時，請再點一次刷新。如果持續超時，請檢查後台日誌。',
    'Backend fault, communication may be broken. Please check the backend log and restart it.': '後台程序出現故障，通訊可能已中斷，請檢查後台日誌並重啟後台程序。',
    'Insufficient registers!': '超出寄存器數量！',
    'Invalid incoming data was ignored. Further errors will not be shown repeatedly.': '收到的數據無法解析，已忽略。後續同類錯誤不會重複提示。',
    
    'Config file error, related functions may not work:': '配置文件有誤，相關功能可能無法使用：',
    'range must be [min, max, step] or [[min, max, step], ...]: %s':
        '範圍須寫成 [最小值, 最大值, 步長] 或 [[最小值, 最大值, 步長], ...]：%s',
    'range bounds must be numbers: %s': '範圍的端點必須是數字：%s',
    'range min must not be above max: %s': '範圍的最小值不能大於最大值：%s',
    'range step must be above 0: %s': '範圍的步長必須大於 0：%s',
    '%s: "%s" is not a number': '%s："%s" 不是數字',
    'expected %s values, got %s': '需要 %s 個值，實際為 %s 個',
    '%s: %s is outside %s': '%s：%s 超出允許範圍 %s',
    'reg.pin must be a list of register names.': 'reg.pin 必須是暫存器名稱的列表。',
    'reg.dft must be an object: register name -> default value.': 'reg.dft 必須是物件：暫存器名 -> 預設值。',
    'reg.dft names registers the list does not have: %s': 'reg.dft 裏有暫存器列表中沒有的名字：%s',
    'The device did not answer 3 reads of its default values in a row and is not asked again until the page is reloaded. If it has no such command, add "dft": {} or the default values to "reg" of the config file.':
        '設備連續 3 次沒有回覆讀預設值的指令，刷新頁面前不再讀取。如果設備不支持該指令，請在配置文件的 "reg" 裏加上 "dft": {} 或預設值。',
    'reg.sets.%s has both show and hide, only show is used.': 'reg.sets.%s 同時有 show 和 hide，只用 show。',
    'reg.sets.%s names registers the list does not have: %s': 'reg.sets.%s 裏有暫存器列表中沒有的名字：%s',
    'Register list is empty.': '寄存器列表為空。',
    'Register list is out of order, addresses must ascend without overlap: %s': '寄存器列表順序有誤，地址必須遞增且不重疊：%s',
    'Plot list is empty.': '波形列表為空。',
    'Plot mask register not found: %s': '波形使能寄存器不存在：%s',
    'label list is empty.': '曲線列表為空。',
    'data register not found: %s': '數據寄存器不存在：%s',
    'config register not found: %s': '配置寄存器不存在：%s',
    'config register has too few slots: %s': '配置寄存器條目數量不足：%s',
    'a formula line must be "name": expression, got: %s': '公式每行須為 "名稱": 表達式，收到：%s',
    'formula "%s" has no expression': '公式 "%s" 沒有內容',
    'an overlay line must be "name": base, ofs, len, fmt, got: %s':
        '疊加項每行須為 "名稱": 基址, 偏移, 長度, 類型，收到：%s',
    'shared by all plots, "name": base, ofs, len, fmt':
        '所有波形共用，格式 "名稱": 基址, 偏移, 長度, 類型',
    'The config file already matches, nothing to save.': '配置文件已經一致，無需寫入。',
    'Load default succeeded.': '加載預設成功。',
    'Write the button groups into %s?': '將按鍵分組寫入 %s？',
    'Write the plot settings into %s?': '將波形設置寫入 %s？',
    'Saved to %s, the previous version is kept as a .bak file.':
        '已寫入 %s，原檔案已備份為同名的 .bak 檔案。',
    'Saved plot channels no longer fit the config file, the default was restored.':
        '保存的波形通道與配置文件不符，已恢復預設。',
    'CDNET address must be 3 hex bytes, e.g. 80:00:fe, not: %s': 'CDNET 地址須為 3 個十六進制位元組，如 80:00:fe，而不是：%s',
    '"%s" is not an integer': '"%s" 不是整數',
    '"%s" does not fit in %s bits': '"%s" 超出 %s 位元的範圍',
    '"%s" is not a number': '"%s" 不是數字',
    'The plot config register %s is in no W group, add one with Button Edit.': '波形配置寄存器 %s 不在任何 W 分組中，請用「按鍵編輯」添加。',
    '"%s" is not a hex byte': '"%s" 不是十六進制位元組',
    'The button groups are being edited (Button Edit is on), finish that first.': '正在編輯按鈕分組（按鍵編輯 已打開），請先完成。',
    'An upgrade is running, switch the set once it is done.': '正在升級，完成後再切換寄存器分組。'
};

export { trans_zh_tw };
