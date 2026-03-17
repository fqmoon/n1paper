// 命令执行器主分发器
// 负责解析命令头并分发给对应的处理器

import { RenderCommandExecutor } from './render-command-executor.js';
import { BusinessCommandExecutor } from './business-command-executor.js';
import {
    CMD_CATEGORY_RENDER,
    CMD_CATEGORY_BUSINESS,
    RENDER_CMD_REGISTER_RESOURCE,
    RENDER_CMD_UPDATE_RESOURCE,
    RENDER_CMD_DRAW_INSTANCED,
    parseCommandType
} from './command-constants.js';

export class CommandExecutor {
    constructor(renderContext) {
        this.renderContext = renderContext;
        
        // 创建专用处理器
        this.renderExecutor = new RenderCommandExecutor(renderContext);
        this.businessExecutor = new BusinessCommandExecutor();
        
        // 统计信息
        this.stats = {
            renderCommands: 0,
            businessCommands: 0,
            totalCommands: 0
        };
    }

    // 获取渲染命令处理器（供高级使用）
    getRenderExecutor() {
        return this.renderExecutor;
    }

    // 获取业务命令处理器（供高级使用）
    getBusinessExecutor() {
        return this.businessExecutor;
    }

    // 执行资源注册命令（初始化阶段使用，不进入渲染帧）
    executeResourceRegistration(commandData) {
        if (!commandData || commandData.length === 0) {
            console.warn('没有资源注册命令');
            return;
        }
        
        let offset = 0;
        let commandCount = 0;
        
        while (offset < commandData.length) {
            const alignedOffset = (offset + 7) & ~7;
            const header = this.parseCommandHeader(commandData, alignedOffset);
            if (!header) break;
            
            const { category, cmdId } = parseCommandType(header.type);
            
            // 只处理资源注册和更新命令
            if (category === CMD_CATEGORY_RENDER) {
                if (cmdId === RENDER_CMD_REGISTER_RESOURCE || cmdId === RENDER_CMD_UPDATE_RESOURCE) {
                    this.renderExecutor.executeCommand(cmdId, commandData, alignedOffset + 12);
                }
            }
            
            offset = alignedOffset + header.size;
            commandCount++;
            
            if (commandCount > 1000) {
                console.error('命令数量过多');
                break;
            }
        }
        
        console.log(`资源注册命令执行完成，共 ${commandCount} 个命令`);
    }

    // 解析命令头
    parseCommandHeader(data, offset) {
        if (offset + 12 > data.length) return null;
        
        const header = new Uint32Array(data.buffer, data.byteOffset + offset, 3);
        const [type, size, cmdOffset] = header;
        
        return { type, size, offset: cmdOffset };
    }

    // 执行命令序列
    executeCommands(commandData) {
        if (!commandData || commandData.length === 0) {
            console.warn('没有命令可执行');
            return;
        }
        
        console.log('命令缓冲区数据:', commandData);
        
        // 重置统计
        this.stats = {
            renderCommands: 0,
            businessCommands: 0,
            totalCommands: 0
        };
        
        try {
            // 开始渲染帧（如果有渲染命令会用到）
            this.renderExecutor.beginFrame();
            
            let offset = 0;
            let commandCount = 0;
            
            // 解析并执行命令
            while (offset < commandData.length) {
                // 确保偏移是8字节对齐的
                const alignedOffset = (offset + 7) & ~7;
                
                if (alignedOffset !== offset) {
                    console.log(`跳过填充字节: ${alignedOffset - offset} 字节`);
                }
                
                const header = this.parseCommandHeader(commandData, alignedOffset);
                if (!header) break;
                
                // 解析命令类型
                const { category, cmdId } = parseCommandType(header.type);
                
                console.log(`执行命令 ${commandCount + 1}: 类型=0x${header.type.toString(16)}, 大类=${category}, 编号=${cmdId}, 大小=${header.size}`);
                
                // 根据大类分发到对应处理器
                switch (category) {
                    case CMD_CATEGORY_RENDER:
                        this.renderExecutor.executeCommand(cmdId, commandData, alignedOffset + 12);
                        this.stats.renderCommands++;
                        break;
                    case CMD_CATEGORY_BUSINESS:
                        this.businessExecutor.executeCommand(cmdId, commandData, alignedOffset + 12);
                        this.stats.businessCommands++;
                        break;
                    default:
                        console.warn(`未知的命令大类: ${category}`);
                }
                
                // 跳到下一个命令
                offset = alignedOffset + header.size;
                commandCount++;
                this.stats.totalCommands++;
                
                // 防止无限循环
                if (commandCount > 1000) {
                    console.error('命令数量过多，可能存在错误');
                    break;
                }
            }
            
            // 结束渲染帧
            this.renderExecutor.endFrame();
            
            console.log(`成功执行了 ${commandCount} 个命令:`);
            console.log(`  - 渲染命令: ${this.stats.renderCommands}`);
            console.log(`  - 业务命令: ${this.stats.businessCommands}`);
            
        } catch (error) {
            console.error('执行命令失败:', error);
            this.renderExecutor.cleanup();
        }
    }

    // 获取统计信息
    getStats() {
        return { ...this.stats };
    }

    // 清理所有资源
    cleanup() {
        this.renderExecutor.cleanup();
        this.businessExecutor.cleanup();
	// TODO cleanup here?
        this.renderContext.cleanup();
    }
}
