// WebGPU渲染命令执行器
export class CommandExecutor {
    constructor(device, context) {
        this.device = device;
        this.context = context;
        this.renderPipeline = null;
        this.vertexBuffers = new Map();
        this.colorBuffers = new Map();
        this.currentPipeline = null;
        this.currentEncoder = null;
        this.currentPass = null;
        
        // 命令类型定义（与C代码保持一致）
        this.CMD_SET_PIPELINE = 1;
        this.CMD_SET_VERTEX_BUFFER = 2;
        this.CMD_SET_INDEX_BUFFER = 3;
        this.CMD_DRAW = 4;
        this.CMD_DRAW_INDEXED = 5;
        this.CMD_SET_UNIFORM = 6;
        this.CMD_CLEAR = 7;
        this.CMD_PRESENT = 8;
    }
    
    // 设置渲染管线
    setRenderPipeline(pipeline) {
        this.renderPipeline = pipeline;
    }
    
    // 添加顶点缓冲区
    addVertexBuffer(id, buffer) {
        this.vertexBuffers.set(id, buffer);
    }
    
    // 添加颜色缓冲区
    addColorBuffer(id, buffer) {
        this.colorBuffers.set(id, buffer);
    }
    
    // 执行渲染命令
    executeCommands(commandData) {
        if (!commandData || commandData.length === 0) {
            console.warn('没有渲染命令可执行');
            return;
        }
        
        try {
            let offset = 0;
            let commandCount = 0;
            
            // 创建命令编码器
            this.currentEncoder = this.device.createCommandEncoder();
            
            // 开始渲染通道
            this.beginRenderPass();
            
            // 解析并执行命令
            while (offset < commandData.length) {
                const header = this.parseCommandHeader(commandData, offset);
                if (!header) break;
                
                console.log(`执行命令 ${commandCount + 1}: 类型=${header.type}, 大小=${header.size}, 偏移=${header.offset}`);
                
                // 执行具体命令
                switch (header.type) {
                    case this.CMD_CLEAR:
                        this.executeClearCommand(commandData, offset + 8);
                        break;
                    case this.CMD_SET_PIPELINE:
                        this.executeSetPipelineCommand(commandData, offset + 8);
                        break;
                    case this.CMD_SET_VERTEX_BUFFER:
                        this.executeSetVertexBufferCommand(commandData, offset + 8);
                        break;
                    case this.CMD_DRAW:
                        this.executeDrawCommand(commandData, offset + 8);
                        break;
                    case this.CMD_PRESENT:
                        this.executePresentCommand();
                        break;
                    default:
                        console.warn(`未知的命令类型: ${header.type}`);
                }
                
                offset += header.size;
                commandCount++;
                
                // 防止无限循环
                if (commandCount > 1000) {
                    console.error('命令数量过多，可能存在错误');
                    break;
                }
            }
            
            // 结束渲染通道
            if (this.currentPass) {
                this.currentPass.end();
            }
            
            // 提交命令
            const commandBuffer = this.currentEncoder.finish();
            this.device.queue.submit([commandBuffer]);
            
            console.log(`成功执行了 ${commandCount} 个渲染命令`);
            
        } catch (error) {
            console.error('执行渲染命令失败:', error);
        } finally {
            this.cleanup();
        }
    }
    
    // 解析命令头
    parseCommandHeader(data, offset) {
        if (offset + 8 > data.length) return null;
        
        // 读取命令头 (3个uint32_t: type, size, offset)
        const type = new Uint32Array(data.buffer, data.byteOffset + offset, 1)[0];
        const size = new Uint32Array(data.buffer, data.byteOffset + offset + 4, 1)[0];
        const cmdOffset = new Uint32Array(data.buffer, data.byteOffset + offset + 8, 1)[0];
        
        return { type, size, offset: cmdOffset };
    }
    
    // 开始渲染通道
    beginRenderPass() {
        const canvasTexture = this.context.getCurrentTexture();
        const renderPassDescriptor = {
            colorAttachments: [{
                view: canvasTexture.createView(),
                loadOp: 'clear',
                storeOp: 'store',
                clearValue: { r: 0.1, g: 0.1, b: 0.1, a: 1.0 }
            }]
        };
        
        this.currentPass = this.currentEncoder.beginRenderPass(renderPassDescriptor);
        
        // 默认使用第一个可用的管线
        if (this.renderPipeline) {
            this.currentPass.setPipeline(this.renderPipeline);
            this.currentPipeline = this.renderPipeline;
        }
    }
    
    // 执行清除命令
    executeClearCommand(data, offset) {
        // 清除命令: 4个float颜色 + 1个float深度 + 1个uint32_t标志
        const clearColor = new Float32Array(data.buffer, data.byteOffset + offset, 4);
        const clearDepth = new Float32Array(data.buffer, data.byteOffset + offset + 16, 1)[0];
        const clearFlags = new Uint32Array(data.buffer, data.byteOffset + offset + 20, 1)[0];
        
        console.log(`清除命令: 颜色=[${clearColor.join(', ')}], 深度=${clearDepth}, 标志=${clearFlags}`);
        
        // 注意：清除操作已经在beginRenderPass时完成
        // 这里可以记录状态，用于后续优化
    }
    
    // 执行设置管线命令
    executeSetPipelineCommand(data, offset) {
        // 设置管线命令: 2个uint32_t (pipeline_id, bind_group_id)
        const pipelineId = new Uint32Array(data.buffer, data.byteOffset + offset, 1)[0];
        const bindGroupId = new Uint32Array(data.buffer, data.byteOffset + offset + 4, 1)[0];
        
        console.log(`设置管线命令: PipelineID=${pipelineId}, BindGroupID=${bindGroupId}`);
        
        if (this.renderPipeline) {
            this.currentPass.setPipeline(this.renderPipeline);
            this.currentPipeline = this.renderPipeline;
        }
    }
    
    // 执行设置顶点缓冲区命令
    executeSetVertexBufferCommand(data, offset) {
        // 设置顶点缓冲区命令: 2个uint32_t + 2个uint64_t
        const slot = new Uint32Array(data.buffer, data.byteOffset + offset, 1)[0];
        const bufferId = new Uint32Array(data.buffer, data.byteOffset + offset + 4, 1)[0];
        const bufferOffset = Number(new BigUint64Array(data.buffer, data.byteOffset + offset + 8, 1)[0]);
        const bufferSize = Number(new BigUint64Array(data.buffer, data.byteOffset + offset + 16, 1)[0]);
        
        console.log(`设置顶点缓冲区命令: 槽位=${slot}, 缓冲区ID=${bufferId}, 偏移=${bufferOffset}, 大小=${bufferSize}`);
        
        // 根据槽位设置顶点缓冲区或颜色缓冲区
        if (slot === 0) {
            const vertexBuffer = this.vertexBuffers.get(bufferId);
            if (vertexBuffer) {
                this.currentPass.setVertexBuffer(slot, vertexBuffer, bufferOffset, bufferSize);
            } else {
                console.warn(`顶点缓冲区 ${bufferId} 未找到`);
            }
        } else if (slot === 1) {
            const colorBuffer = this.colorBuffers.get(bufferId);
            if (colorBuffer) {
                this.currentPass.setVertexBuffer(slot, colorBuffer, bufferOffset, bufferSize);
            } else {
                console.warn(`颜色缓冲区 ${bufferId} 未找到`);
            }
        }
    }
    
    // 执行绘制命令
    executeDrawCommand(data, offset) {
        // 绘制命令: 4个uint32_t
        const vertexCount = new Uint32Array(data.buffer, data.byteOffset + offset, 1)[0];
        const instanceCount = new Uint32Array(data.buffer, data.byteOffset + offset + 4, 1)[0];
        const firstVertex = new Uint32Array(data.buffer, data.byteOffset + offset + 8, 1)[0];
        const firstInstance = new Uint32Array(data.buffer, data.byteOffset + offset + 12, 1)[0];
        
        console.log(`绘制命令: 顶点数=${vertexCount}, 实例数=${instanceCount}, 起始顶点=${firstVertex}, 起始实例=${firstInstance}`);
        
        // 执行绘制
        this.currentPass.draw(vertexCount, instanceCount, firstVertex, firstInstance);
    }
    
    // 执行呈现命令
    executePresentCommand() {
        console.log('呈现命令: 准备显示渲染结果');
        // 呈现操作在提交命令队列时自动完成
    }
    
    // 清理资源
    cleanup() {
        this.currentEncoder = null;
        this.currentPass = null;
        this.currentPipeline = null;
    }
}
