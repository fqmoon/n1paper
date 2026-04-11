export class WebGPURenderer {
    constructor(canvas) {
        /**
         * @type HTMLCanvasElement
         */
        this.canvas = canvas;
        /**
         * @type GPUDevice?
         */
        this.device = null;
        /**
         * @type GPUCanvasContext?
         */
        this.context = null;
        /**
         * @type GPURenderPipeline?
         */
        this.renderPipeline = null;
        /**
         * @type GPURenderPipeline
         */
        this.sdfPipeline = null;
        /**
         * @type GPUBuffer?
         */
        this.vertexBuffer = null;
        this.colorBuffer = null;
        this.uniformBuffer = null;
        this.bindGroup = null;
        // 此处只是当前类自己追踪以反注册，与object id相关的在ResourceManager中
        this.resources = new Set(); // 跟踪所有GPU资源

        /**
         * @type GPUBindGroupLayout
         */
        this._strokeLayout = null;
        /**
         * @type GPUBindGroupLayout
         */
        this._uniformLayout = null;

        /**
         * 这个buffer放renderer里，因为它和Renderer在逻辑上1对1绑定
         * @type GPUBuffer
         */
        this._uniformBuffer = null;
        /**
         * @type GPUBindGroup
         */
        this._uniformBindGroup = null;
    }

    getStrokeLayout() {
        return this._strokeLayout
    }

    async init() {
        // 检查WebGPU支持
        if (!navigator.gpu) {
            throw new Error('WebGPU not supported');
        }

        // 请求适配器
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) {
            throw new Error('Failed to get WebGPU adapter');
        }

        // 请求设备
        this.device = await adapter.requestDevice();

        // 配置canvas上下文
        this.context = this.canvas.getContext('webgpu');
        const canvasFormat = navigator.gpu.getPreferredCanvasFormat();

        this.context.configure({
            device: this.device,
            format: canvasFormat,
        });

        // 创建渲染管线
        await this.createRenderPipeline(canvasFormat);
        await this.createSdfPipeline(canvasFormat);
    }

    async createRenderPipeline(format) {
        // 着色器代码
        const shaderCode = `
            struct VertexOutput {
                @builtin(position) Position: vec4<f32>,
                @location(0) Color: vec3<f32>,
            }

            @vertex
            fn vs_main(
                @location(0) position: vec3<f32>,
                @location(1) color: vec3<f32>
            ) -> VertexOutput {
                var output: VertexOutput;
                output.Position = vec4<f32>(position, 1.0);
                output.Color = color;
                return output;
            }

            @fragment
            fn fs_main(@location(0) color: vec3<f32>) -> @location(0) vec4<f32> {
                return vec4<f32>(color, 1.0);
            }
        `;

        const shaderModule = this.device.createShaderModule({
            code: shaderCode
        });

        // 创建渲染管线
        this.renderPipeline = this.device.createRenderPipeline({
            layout: 'auto',
            vertex: {
                module: shaderModule,
                entryPoint: 'vs_main',
                buffers: [
                    {
                        arrayStride: 12, // 3 floats * 4 bytes
                        attributes: [{
                            shaderLocation: 0,
                            offset: 0,
                            format: 'float32x3'
                        }]
                    },
                    {
                        arrayStride: 12, // 3 floats * 4 bytes
                        attributes: [{
                            shaderLocation: 1,
                            offset: 0,
                            format: 'float32x3'
                        }]
                    }
                ]
            },
            fragment: {
                module: shaderModule,
                entryPoint: 'fs_main',
                targets: [{
                    format: format
                }]
            },
            primitive: {
                topology: 'triangle-list'
            }
        });
    }

    async createSdfPipeline(format) {
        this._strokeLayout = this.device.createBindGroupLayout({
            entries: [{
                binding: 0,
                visibility: GPUShaderStage.FRAGMENT,
                buffer: { type: "read-only-storage" }
            }]
        })

        this._uniformLayout = this.device.createBindGroupLayout({
            entries: [{
                binding: 0,
                visibility: GPUShaderStage.FRAGMENT,
                buffer: { type: "uniform" }
            }]
        })

        this._uniformBuffer = this.device.createBuffer({
            size: 8,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        })

        this._uniformBindGroup = this.device.createBindGroup({
            layout: this._uniformLayout,
            entries: [{
                binding: 0,
                resource: { buffer: this._uniformBuffer }
            }]
        })

        const pipelineLayout = this.device.createPipelineLayout({
            bindGroupLayouts: [this._strokeLayout, this._uniformLayout]
        })

        // 着色器代码
        const shaderCode = `
struct SceneUniforms {
    resolution: vec2f, // 画布的宽和高
};

@group(1) @binding(0) var<uniform> scene: SceneUniforms;

fn nearestK(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ap = p - a;
  let ab = b - a;

  let k = clamp(dot(ap, ab) / dot(ab, ab), 0.0, 1.0);
  return k;
}

// 硬编码图元
@vertex
fn vs_main(@builtin(vertex_index) vertexIndex: u32) -> @builtin(position) vec4f {
    // 没有使用QUAD，用三角形覆盖全屏会更快
    const pos = array<vec2f, 3>(
        vec2f(-1.0, -1.0),
        vec2f(3.0, -1.0),
        vec2f(-1.0, 3.0),
    );
    return vec4f(pos[vertexIndex], 0.0, 1.0);
}

@group(0) @binding(0) var<storage, read> points: array<vec2f>;

@fragment
fn fs_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let pos = position.xy;
  let uv = pos / scene.resolution;

  var minDis = 9999999.0f;
  let pointCount = arrayLength(&points);
  for(var i = 0u; i < pointCount-1; i+=1){
    let k = nearestK(uv, points[i], points[i+1]);
    let q = mix(points[i], points[i+1], k);
    let dis = length(q - uv);
    // TODO square优化
    minDis = min(minDis, dis);
  }

  var color: f32;
  if(minDis < 0.01f) {color = 1.0f;}
  else {color = 0.0f;}
  return vec4f(vec2f(color), 0f, 1f);
//   return vec4f(1f);
}
        `;

        const shaderModule = this.device.createShaderModule({
            code: shaderCode
        });

        // 创建渲染管线
        this.sdfPipeline = this.device.createRenderPipeline({
            layout: pipelineLayout,
            vertex: {
                module: shaderModule,
                entryPoint: 'vs_main',
            },
            fragment: {
                module: shaderModule,
                entryPoint: 'fs_main',
                targets: [{
                    format: format
                }]
            },
            primitive: {
                topology: 'triangle-list'
            }
        });

        // 让gpu报告错误
        const compInfo = await shaderModule.getCompilationInfo();
        if (compInfo.messages.length > 0) {
            console.warn("WGSL 编译报告:");
            compilationInfo.messages.forEach(msg => {
                const type = msg.type; // 'error', 'warning', or 'info'
                console.log(`[${type}] 行 ${msg.lineNum}:${msg.linePos} - ${msg.message}`);

                // 如果你想在控制台精确定位出错的代码行
                if (type === 'error') {
                    const lines = wgslCode.split('\n');
                    console.log("%c 出错行内容: " + lines[msg.lineNum - 1], "color: red; font-weight: bold;");
                }
            });
        }
    }

    // TODO 三角形用，需要删除
    createBuffers(vertices, colors) {
        // 创建顶点缓冲区
        this.vertexBuffer = this.device.createBuffer({
            size: vertices.byteLength,
            usage: GPUBufferUsage.VERTEX,
            mappedAtCreation: true,
        });

        new Float32Array(this.vertexBuffer.getMappedRange()).set(vertices);
        this.vertexBuffer.unmap();
        this.resources.add(this.vertexBuffer);

        // 创建颜色缓冲区
        this.colorBuffer = this.device.createBuffer({
            size: colors.byteLength,
            usage: GPUBufferUsage.VERTEX,
            mappedAtCreation: true,
        });

        new Float32Array(this.colorBuffer.getMappedRange()).set(colors);
        this.colorBuffer.unmap();
        this.resources.add(this.colorBuffer);
    }

    // 创建GPU缓冲区（供命令执行器使用）
    createBuffer(data, usage) {
        const buffer = this.device.createBuffer({
            size: data.byteLength,
            usage: usage,
            mappedAtCreation: true,
        });

        new Uint8Array(buffer.getMappedRange()).set(new Uint8Array(data));
        buffer.unmap();

        this.resources.add(buffer);
        return buffer;
    }

    // 清理所有资源
    cleanup() {
        // 销毁所有GPU资源
        this.resources.forEach(resource => {
            if (resource && typeof resource.destroy === 'function') {
                resource.destroy();
            }
        });
        this.resources.clear();

        // 清理引用
        this.vertexBuffer = null;
        this.colorBuffer = null;
        this.uniformBuffer = null;
        this.bindGroup = null;
        this.renderPipeline = null;
    }

    render() {
        if (!this.vertexBuffer || !this.colorBuffer) {
            return;
        }

        // 创建命令编码器
        const commandEncoder = this.device.createCommandEncoder();

        // 开始渲染通道
        const renderPass = commandEncoder.beginRenderPass({
            colorAttachments: [{
                view: this.context.getCurrentTexture().createView(),
                loadOp: 'clear',
                storeOp: 'store',
                clearValue: { r: 0.1, g: 0.1, b: 0.1, a: 1.0 }
            }]
        });

        // 设置渲染管线
        renderPass.setPipeline(this.renderPipeline);

        // 设置顶点缓冲区
        renderPass.setVertexBuffer(0, this.vertexBuffer);
        renderPass.setVertexBuffer(1, this.colorBuffer);

        // 绘制三角形
        renderPass.draw(3, 1, 0, 0);

        // 结束渲染通道
        renderPass.end();

        // 提交命令
        this.device.queue.submit([commandEncoder.finish()]);
    }

    resize(width, height) {
        this.canvas.width = width;
        this.canvas.height = height;

        console.log(`set uniform resolution=${width},${height}`)
        const resolution = new Float32Array([width, height])
        this.device.queue.writeBuffer(this._uniformBuffer, 0, resolution)

        if (this.context) {
            this.render();
        }
    }

    getUniformBindGroup() {
        return this._uniformBindGroup
    }
}
