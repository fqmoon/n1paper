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
        
        // 命令大类掩码
        this.CMD_CATEGORY_MASK = 0xFF000000;
        this.CMD_ID_MASK = 0x00FFFFFF;
        
        this.CMD_CATEGORY_RENDER = 0x00;
        this.CMD_CATEGORY_BUSINESS = 0x01;
        
        // 渲染命令编号（低24位，与C代码保持一致）
        this.RENDER_CMD_SET_PIPELINE = 1;
        this.RENDER_CMD_SET_VERTEX_BUFFER = 2;
        this.RENDER_CMD_SET_INDEX_BUFFER = 3;
        this.RENDER_CMD_DRAW = 4;
        this.RENDER_CMD_DRAW_INDEXED = 5;
        this.RENDER_CMD_SET_UNIFORM = 6;
        this.RENDER_CMD_CLEAR = 7;
        this.RENDER_CMD_PRESENT = 8;
        
        // 业务命令编号（低24位）
        this.BUSINESS_CMD_INIT_SCENE = 1;
        this.BUSINESS_CMD_LOAD_RESOURCE = 2;
        this.BUSINESS_CMD_UPDATE_STATE = 3;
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
        
        // 打印命令缓冲区原始数据（用于调试）
        console.log('命令缓冲区数据:', commandData);
        
        try {
            let offset = 0;
            let commandCount = 0;
            
            // 创建命令编码器
            this.currentEncoder = this.device.createCommandEncoder();
            
            // 开始渲染通道
            this.beginRenderPass();
            
            // 解析并执行命令
            while (offset < commandData.length) {
                // 确保偏移是8字节对齐的
                const alignedOffset = (offset + 7) & ~7;
                
                // 如果不对齐，打印警告（调试用）
                if (alignedOffset !== offset) {
                    console.log(`跳过填充字节: ${alignedOffset - offset} 字节`);
                }
                
                const header = this.parseCommandHeader(commandData, alignedOffset);
                if (!header) break;
                
                // 解析命令大类和编号
                const category = (header.type >>> 24) & 0xFF;
                const cmdId = header.type & 0x00FFFFFF;
                
                console.log(`执行命令 ${commandCount + 1}: 类型=0x${header.type.toString(16)}, 大类=${category}, 编号=${cmdId}, 大小=${header.size}, 偏移=${header.offset}`);
                
                // 根据大类分发
                if (category === this.CMD_CATEGORY_RENDER) {
                    // 执行渲染命令（从对齐后的位置+12开始）
                    switch (cmdId) {
                        case this.RENDER_CMD_CLEAR:
                            this.executeClearCommand(commandData, alignedOffset + 12);
                            break;
                        case this.RENDER_CMD_SET_PIPELINE:
                            this.executeSetPipelineCommand(commandData, alignedOffset + 12);
                            break;
                        case this.RENDER_CMD_SET_VERTEX_BUFFER:
                            this.executeSetVertexBufferCommand(commandData, alignedOffset + 12);
                            break;
                        case this.RENDER_CMD_DRAW:
                            this.executeDrawCommand(commandData, alignedOffset + 12);
                            break;
                        case this.RENDER_CMD_PRESENT:
                            this.executePresentCommand();
                            break;
                        default:
                            console.warn(`未知的渲染命令编号: ${cmdId}`);
                    }
                } else if (category === this.CMD_CATEGORY_BUSINESS) {
                    // 执行业务命令
                    this.executeBusinessCommand(cmdId, commandData, alignedOffset + 12);
                } else {
                    console.warn(`未知的命令大类: ${category}`);
                }
                
                // 跳到下一个命令（使用header.size，它已经包含填充）
                offset = alignedOffset + header.size;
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
        if (offset + 12 > data.length) return null;
        
        // 读取命令头 (3个uint32_t: type, size, offset)
        const header = new Uint32Array(data.buffer, data.byteOffset + offset, 3);
        const [type, size, cmdOffset] = header;
        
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
    
    // 执行清除命令（传入的offset已跳过命令头）
    executeClearCommand(data, offset) {
        // 清除命令: 4个float颜色 + 1个float深度 + 1个uint32_t标志
        const clearColor = new Float32Array(data.buffer, data.byteOffset + offset, 4);
        const clearDepth = new Float32Array(data.buffer, data.byteOffset + offset + 16, 1)[0];
        const clearFlags = new Uint32Array(data.buffer, data.byteOffset + offset + 20, 1)[0];
        
        console.log(`清除命令: 颜色=[${clearColor.join(', ')}], 深度=${clearDepth}, 标志=${clearFlags}`);
        
        // 注意：清除操作已经在beginRenderPass时完成
        // 这里可以记录状态，用于后续优化
    }
    
    // 执行设置管线命令（传入的offset已跳过命令头）
    executeSetPipelineCommand(data, offset) {
        // 设置管线命令: 2个uint32_t (pipeline_id, bind_group_id)
        const header = new Uint32Array(data.buffer, data.byteOffset + offset, 2);
        const [pipelineId, bindGroupId] = header;
        
        console.log(`设置管线命令: PipelineID=${pipelineId}, BindGroupID=${bindGroupId}`);
        
        if (this.renderPipeline) {
            this.currentPass.setPipeline(this.renderPipeline);
            this.currentPipeline = this.renderPipeline;
        }
    }
    
    // 执行设置顶点缓冲区命令（传入的offset已跳过命令头）
    executeSetVertexBufferCommand(data, offset) {
        // 设置顶点缓冲区命令: 2个uint32_t + 4字节填充 + 2个uint64_t
        const header = new Uint32Array(data.buffer, data.byteOffset + offset, 2);
        const [slot, bufferId] = header;
        // offset + 8 是填充字段，跳过
        const bufferOffset = Number(new BigUint64Array(data.buffer, data.byteOffset + offset + 12, 1)[0]);
        const bufferSize = Number(new BigUint64Array(data.buffer, data.byteOffset + offset + 20, 1)[0]);
        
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
    
    // 执行绘制命令（传入的offset已跳过命令头）
    executeDrawCommand(data, offset) {
        // 绘制命令: 4个uint32_t
        const drawParams = new Uint32Array(data.buffer, data.byteOffset + offset, 4);
        const [vertexCount, instanceCount, firstVertex, firstInstance] = drawParams;
        
        console.log(`绘制命令: 顶点数=${vertexCount}, 实例数=${instanceCount}, 起始顶点=${firstVertex}, 起始实例=${firstInstance}`);
        
        // 执行绘制
        this.currentPass.draw(vertexCount, instanceCount, firstVertex, firstInstance);
    }
    
    // 执行呈现命令
    executePresentCommand() {
        console.log('呈现命令: 准备显示渲染结果');
        // 呈现操作在提交命令队列时自动完成
    }
    
    // 执行业务命令
    executeBusinessCommand(cmdId, data, offset) {
        switch (cmdId) {
            case this.BUSINESS_CMD_INIT_SCENE:
                console.log('业务命令: 初始化场景');
                // TODO: 实现场景初始化
                break;
            case this.BUSINESS_CMD_LOAD_RESOURCE:
                console.log('业务命令: 加载资源');
                // TODO: 实现资源加载
                break;
            case this.BUSINESS_CMD_UPDATE_STATE:
                console.log('业务命令: 更新状态');
                // TODO: 实现状态更新
                break;
            default:
                console.warn(`未知的业务命令编号: ${cmdId}`);
        }
    }
    
    // 清理资源
    cleanup() {
        this.currentEncoder = null;
        this.currentPass = null;
        this.currentPipeline = null;
    }
}
