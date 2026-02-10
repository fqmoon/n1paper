// 业务命令执行器
// 负责处理所有业务类命令（CMD_CATEGORY_BUSINESS）

import {
    BUSINESS_CMD_INIT_SCENE,
    BUSINESS_CMD_LOAD_RESOURCE,
    BUSINESS_CMD_UPDATE_STATE
} from './command-constants.js';

export class BusinessCommandExecutor {
    constructor() {
        // 业务状态
        this.sceneState = null;
        this.resources = new Map();
        
        // 命令处理映射表
        this.commandHandlers = new Map([
            [BUSINESS_CMD_INIT_SCENE, this.handleInitScene.bind(this)],
            [BUSINESS_CMD_LOAD_RESOURCE, this.handleLoadResource.bind(this)],
            [BUSINESS_CMD_UPDATE_STATE, this.handleUpdateState.bind(this)]
        ]);
    }

    // 执行单个业务命令
    executeCommand(cmdId, data, offset) {
        const handler = this.commandHandlers.get(cmdId);
        if (handler) {
            handler(data, offset);
        } else {
            console.warn(`未知的业务命令编号: ${cmdId}`);
        }
    }

    // 处理初始化场景命令
    handleInitScene(data, offset) {
        console.log('业务命令: 初始化场景');
        
        // 解析命令数据（根据实际协议定义）
        // 这里假设数据结构: { uint32_t scene_id, uint32_t flags }
        if (data && offset + 8 <= data.length) {
            const params = new Uint32Array(data.buffer, data.byteOffset + offset, 2);
            const [sceneId, flags] = params;
            
            this.sceneState = {
                id: sceneId,
                flags: flags,
                initialized: true,
                timestamp: Date.now()
            };
            
            console.log(`  场景初始化完成: ID=${sceneId}, Flags=${flags}`);
        } else {
            // 简化版本，无参数
            this.sceneState = {
                initialized: true,
                timestamp: Date.now()
            };
            console.log('  场景初始化完成（简化模式）');
        }
        
        // TODO: 发送确认回执到WASM层（如果需要）
    }

    // 处理加载资源命令
    handleLoadResource(data, offset) {
        console.log('业务命令: 加载资源');
        
        if (!data || offset + 8 > data.length) {
            console.warn('  资源加载命令数据不足');
            return;
        }
        
        // 解析: { uint32_t resource_id, uint32_t resource_type }
        const params = new Uint32Array(data.buffer, data.byteOffset + offset, 2);
        const [resourceId, resourceType] = params;
        
        // 模拟资源加载
        const resourceInfo = {
            id: resourceId,
            type: resourceType,
            status: 'loading',
            loadedAt: null
        };
        
        this.resources.set(resourceId, resourceInfo);
        
        // TODO: 实际异步加载资源
        console.log(`  开始加载资源: ID=${resourceId}, Type=${resourceType}`);
        
        // 模拟加载完成
        setTimeout(() => {
            resourceInfo.status = 'loaded';
            resourceInfo.loadedAt = Date.now();
            console.log(`  资源加载完成: ID=${resourceId}`);
        }, 100);
    }

    // 处理更新状态命令
    handleUpdateState(data, offset) {
        console.log('业务命令: 更新状态');
        
        if (!data || offset + 12 > data.length) {
            console.warn('  状态更新命令数据不足');
            return;
        }
        
        // 解析: { uint32_t state_id, uint32_t value, uint32_t flags }
        const params = new Uint32Array(data.buffer, data.byteOffset + offset, 3);
        const [stateId, value, flags] = params;
        
        console.log(`  状态更新: ID=${stateId}, Value=${value}, Flags=${flags}`);
        
        // TODO: 根据 state_id 更新对应的游戏/应用状态
        // 可以扩展为状态机、事件系统等
    }

    // 注册自定义业务命令处理器
    registerCommandHandler(cmdId, handler) {
        this.commandHandlers.set(cmdId, handler);
    }

    // 获取场景状态
    getSceneState() {
        return this.sceneState;
    }

    // 获取资源信息
    getResource(resourceId) {
        return this.resources.get(resourceId);
    }

    // 获取所有资源
    getAllResources() {
        return Array.from(this.resources.values());
    }

    // 清理资源
    cleanup() {
        this.sceneState = null;
        this.resources.clear();
    }
}
