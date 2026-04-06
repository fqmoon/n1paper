// 命令常量定义
// 由 command-constants.js 统一管理，避免重复定义

// 命令大类掩码
export const CMD_CATEGORY_MASK = 0xFF000000;
export const CMD_ID_MASK = 0x00FFFFFF;

// 命令大类（高8位）
export const CMD_CATEGORY_RENDER = 0x00;
export const CMD_CATEGORY_BUSINESS = 0x01;

// 渲染命令编号（低24位，与C代码保持一致）
export const RENDER_CMD_SET_PIPELINE = 1;
export const RENDER_CMD_CLEAR = 7;
export const RENDER_CMD_PRESENT = 8;
export const RENDER_CMD_REGISTER_RESOURCE = 9;  // 新增：注册资源
export const RENDER_CMD_UPDATE_RESOURCE = 10;   // 新增：更新资源
export const RENDER_CMD_DRAW_OBJECT = 11;       // 新增：绘制对象
// TODO 改名，不是INSTANCE，不过也可以先借这个命令？
export const RENDER_CMD_DRAW_INSTANCED = 12;    // 新增：实例化渲染

// 业务命令编号（低24位）
export const BUSINESS_CMD_INIT_SCENE = 1;
export const BUSINESS_CMD_LOAD_RESOURCE = 2;
export const BUSINESS_CMD_UPDATE_STATE = 3;

// 资源类型
// TODO 未使用？
export const RESOURCE_TYPE_VERTEX = 1;
export const RESOURCE_TYPE_VERTEX_COLOR = 2;
export const RESOURCE_TYPE_INDEX = 3;
export const RESOURCE_TYPE_UNIFORM = 4;
export const RESOURCE_TYPE_INSTANCE = 5;         // 新增：实例数据

// 解析命令类型
export function parseCommandType(type) {
    const category = (type >>> 24) & 0xFF;
    const cmdId = type & 0x00FFFFFF;
    return { category, cmdId };
}

// 构建命令类型
export function makeCommandType(category, cmdId) {
    return (category << 24) | (cmdId & 0x00FFFFFF);
}
