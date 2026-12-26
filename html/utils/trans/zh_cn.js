/*
 * Copyright (c) 2019, Kudo, Inc.
 * All rights reserved.
 *
 * Author: Duke Fong <d@d-l.io>
 */

// cat zh_tw.js | cconv -f UTF8 -t UTF8-CN
let trans_zh_cn = {
    // nav
    'Move up': '上移',
    'Move down': '下移',
    'Fold': '折叠',
    'Keep in the top bar': '固定到顶栏',
    'Take out of the top bar': '从顶栏移除',
    'Language': '语言',
    'Auto': '自动',
    
    // index
    'Index': '首页',
    'Serial': '串口',
    'Refresh': '刷新',
    'Open': '打开',
    'Close': '关闭',
    'Current': '当前',
    
    'Available': '可用',
    
    'Devices': '设备',
    'Set': '设置',
    
    'Scroll end': '滚动到最后',
    'Max Len': '最大长度',
    'Clear': '清除',
    'Prev': '上一个',
    'Next': '下一个',
    
    'Online': '在线',
    'Offline': '离线',
    'Connecting...': '连接中...',
    'Record': '记录',
    'Recording': '记录中',
    'Not recording': '未记录',
    'packets': '个包',
    'marks': '个标记',
    'last': '上次',
    'Every frame on the bus goes into records/*.pcapng; Enter in any Logs window puts a mark into it. Open the file in Wireshark with the wireshark/cdbus.lua of cdbus_tools.':
        '总线上的每一帧都会写入 records/*.pcapng；在任一日志窗口按回车会在记录中插入一个标记。用 Wireshark 加载 cdbus_tools 里的 wireshark/cdbus.lua 后即可打开该文件。',
    'Replay': '回放',
    'Load': '加载',
    'Play to': '播放到',
    'at once': '瞬间',
    'Play': '播放',
    'Pause': '暂停',
    'Rewind': '回到开头',
    'No file loaded': '未加载文件',
    'addresses': '地址',
    'page open': '页面已打开',
    'no page open': '页面未打开',
    'Set Play to this time': '将“播放到”设为此时刻',
    'Open the pages of the devices first, then play: the index log gets every device, each device page its own log and waveforms, and the registers as they were at the time played to. Play on for a later time, or Rewind and play again for an earlier one.': '先打开各设备的页面再播放：首页日志汇总全部设备，每个设备页面得到自己的日志和波形，寄存器显示为播放到该时刻时的值。要看更晚的时刻就继续播放，要看更早的时刻就回到开头再播放。',
    'Open Window': '打开页面',
    
    // ctrl
    'Device': '设备',
    'Regs': '寄存器',
    'Read Info': '读设备信息',
    'Read All': '读取全部',
    'Write All': '写入全部',
    
    'Read per': '读取频率',
    'Highlight Non-Default': '高亮非默认值',
    'No other register group set to choose': '没有其他可选的寄存器分组',
    
    'Button Edit': '按键编辑',
    'Group': '合并组',
    'Ungroup': '取消组',
    'Enable': '使能',
    'Disable': '禁用',
    'Show': '显示',
    'Hide': '隐藏',
    'Show Hidden': '显示隐藏的',
    'Select All': '选择全部',
    'Load Default': '加载默认',
    'Update Config File': '更新配置文件',
    
    'Device Info': '设备信息',
    'Depth': '深度',
    'Realtime': '实时',
    'Re-Calc': '更新计算',
    'Channels': '通道',
    'Formulas': '公式',
    'Overlays': '叠加项',
    '// _d[1] is the first channel, _d[0] the x axis, at(-1) its newest sample':
        '// _d[1] 是第一个通道，_d[0] 是 X 轴，at(-1) 取该通道最新的一个点',
    '// indent to carry one formula on to the next line': '// 缩进表示同一条公式续行',
    '// base is a reg name or an address, ofs and len are bytes':
        '// 基址可以是寄存器名或地址，偏移和长度的单位是字节',
    '// commas in fmt cover several values: pid_dbg[0], pid_dbg[1] ...':
        '// 类型带逗号表示一段里有多个值：pid_dbg[0]、pid_dbg[1] 各是一个通道',
    'Apply': '应用',
    'Slots': '条目',
    'modified': '已修改',
    'one per line, the first is the x axis': '每行一个，第一行是 X 轴',
    'one per line, "name": expression': '每行一个，格式 "名称": 表达式',
    
    'Reboot': '重启',
    'Flash': '烧录',
    'Enter': '进入',
    'Flash Only': '仅烧录',
    
    'No Check': '不检查',
    'Read Back Check': '回读检查',
    'Read CRC Check': '读 CRC 检查',
    
    'Start': '开始',
    'Stop': '停止',
    'Browse': '浏览',
    'Progress': '进度',
    
    'Export': '导出',
    'Import': '导入',
    'Export Data': '导出数据',
    'Import Data': '导入数据',
    'Export CSV': '导出 CSV',
    'Series': '曲线',
    'Range': '范围',
    'Step': '抽取间隔',
    'Significant digits': '有效位数',
    'Rows': '行数',
    'Columns': '列数',
    'No data': '无数据',
    
    'Serial disconnected': '串口断开连接',
    'Device thread dead, please re-open': '串口线程已退出，请重新打开',
    '(input differs, close and re-open to apply)': '（输入框与当前不一致，需关闭后重新打开才生效）',
    'Serial port already opened, please close it first, then open again to apply new settings.': '串口已打开，请先关闭再打开，新设置才会生效。',
    'A page for device address %s is already opened in another window, only one page per device address is allowed.': '设备地址 %s 的页面已在其他窗口打开中，同一设备地址只能打开一个页面。',
    'The index page is already opened in another window, only one index page is allowed.': '首页已在其他窗口打开中，首页只能打开一个。',
    'Close this window and use the existing one. (If the existing one was just closed, wait a few seconds and reload.)': '请关闭本窗口，使用已打开的窗口。（如果已打开的窗口刚刚关闭，请等几秒后刷新本页。）',
    'WebSocket disconnected': 'WebSocket 已断开',
    'The backend may have exited or the connection was lost, please check the backend log and reload the page.': '后台程序可能已退出或连接已断开，请检查后台日志后刷新页面。',
    'No reply from backend, please check the backend log and reload the page.': '后台程序无回复，请检查后台日志后刷新页面。',
    'Reply timeout, please Refresh again. If it persists, check the backend log.': '回复超时，请再点一次刷新。如果持续超时，请检查后台日志。',
    'Backend fault, communication may be broken. Please check the backend log and restart it.': '后台程序出现故障，通讯可能已中断，请检查后台日志并重启后台程序。',
    'Insufficient registers!': '超出寄存器数量！',
    'Invalid incoming data was ignored. Further errors will not be shown repeatedly.': '收到的数据无法解析，已忽略。后续同类错误不会重复提示。',
    
    'Config file error, related functions may not work:': '配置文件有误，相关功能可能无法使用：',
    'range must be [min, max, step] or [[min, max, step], ...]: %s':
        '范围须写成 [最小值, 最大值, 步长] 或 [[最小值, 最大值, 步长], ...]：%s',
    'range bounds must be numbers: %s': '范围的端点必须是数字：%s',
    'range min must not be above max: %s': '范围的最小值不能大于最大值：%s',
    'range step must be above 0: %s': '范围的步长必须大于 0：%s',
    '%s: "%s" is not a number': '%s："%s" 不是数字',
    'expected %s values, got %s': '需要 %s 个值，实际为 %s 个',
    '%s: %s is outside %s': '%s：%s 超出允许范围 %s',
    'reg.pin must be a list of register names.': 'reg.pin 必须是寄存器名称的列表。',
    'reg.dft must be an object: register name -> default value.': 'reg.dft 必须是对象：寄存器名 -> 默认值。',
    'reg.dft names registers the list does not have: %s': 'reg.dft 里有寄存器列表中没有的名字：%s',
    'The device did not answer 3 reads of its default values in a row and is not asked again until the page is reloaded. If it has no such command, add "dft": {} or the default values to "reg" of the config file.':
        '设备连续 3 次没有回复读默认值的指令，刷新页面前不再读取。如果设备不支持该指令，请在配置文件的 "reg" 里加上 "dft": {} 或默认值。',
    'reg.sets.%s has both show and hide, only show is used.': 'reg.sets.%s 同时有 show 和 hide，只用 show。',
    'reg.sets.%s names registers the list does not have: %s': 'reg.sets.%s 里有寄存器列表中没有的名字：%s',
    'Register list is empty.': '寄存器列表为空。',
    'Register list is out of order, addresses must ascend without overlap: %s': '寄存器列表顺序有误，地址必须递增且不重叠：%s',
    'Plot list is empty.': '波形列表为空。',
    'Plot mask register not found: %s': '波形使能寄存器不存在：%s',
    'label list is empty.': '曲线列表为空。',
    'data register not found: %s': '数据寄存器不存在：%s',
    'config register not found: %s': '配置寄存器不存在：%s',
    'config register has too few slots: %s': '配置寄存器条目数量不足：%s',
    'a formula line must be "name": expression, got: %s': '公式每行须为 "名称": 表达式，收到：%s',
    'formula "%s" has no expression': '公式 "%s" 没有内容',
    'an overlay line must be "name": base, ofs, len, fmt, got: %s':
        '叠加项每行须为 "名称": 基址, 偏移, 长度, 类型，收到：%s',
    'shared by all plots, "name": base, ofs, len, fmt':
        '所有波形共用，格式 "名称": 基址, 偏移, 长度, 类型',
    'The config file already matches, nothing to save.': '配置文件已经一致，无需写入。',
    'Load default succeeded.': '加载默认成功。',
    'Write the button groups into %s?': '将按键分组写入 %s？',
    'Write the plot settings into %s?': '将波形设置写入 %s？',
    'Saved to %s, the previous version is kept as a .bak file.':
        '已写入 %s，原文件已备份为同名的 .bak 文件。',
    'Saved plot channels no longer fit the config file, the default was restored.':
        '保存的波形通道与配置文件不符，已恢复默认。',
    'CDNET address must be 3 hex bytes, e.g. 80:00:fe, not: %s': 'CDNET 地址须为 3 个十六进制字节，如 80:00:fe，而不是：%s',
    '"%s" is not an integer': '"%s" 不是整数',
    '"%s" does not fit in %s bits': '"%s" 超出 %s 位的范围',
    '"%s" is not a number': '"%s" 不是数字',
    'The plot config register %s is in no W group, add one with Button Edit.': '波形配置寄存器 %s 不在任何 W 分组中，请用“按键编辑”添加。',
    '"%s" is not a hex byte': '"%s" 不是十六进制字节',
    'The button groups are being edited (Button Edit is on), finish that first.': '正在编辑按钮分组（按键编辑 已打开），请先完成。',
    'An upgrade is running, switch the set once it is done.': '正在升级，完成后再切换寄存器分组。'
};

export { trans_zh_cn };
