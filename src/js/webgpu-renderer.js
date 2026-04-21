export class WebGPURenderer {
    constructor(canvas) {
        /**
         * @type HTMLCanvasElement
         */
        this.canvas = canvas;
        /**
         * @type GPUDevice
         */
        this.device = null;
        /**
         * @type GPUCanvasContext
         */
        this.context = null;
        /**
         * @type GPURenderPipeline
         */
        this.sdfPipeline = null;
        // TODO 与ResourceMgr存在重复？现在没有使用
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

        this.inited = false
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

        await this.createSdfPipeline(canvasFormat);

        this.inited = true
    }

    async createSdfPipeline(format) {
        this._strokeLayout = this.device.createBindGroupLayout({
            entries: [{
                binding: 0,
                visibility: GPUShaderStage.FRAGMENT,
                buffer: { type: "read-only-storage" }
            }, {
                binding: 1,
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

struct StrokePoint {
    x: f32,
    y: f32,
    z: f32,
    width: f32,
    color: u32,
    pressure: f32,
    tilt: f32,
    ori: f32,
    time: vec2<u32>,
};

struct Stroke {
    point_idx: u32,
    point_count: u32,
    aabb_min: vec2f,
    aabb_max: vec2f,
};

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

@group(0) @binding(0) var<storage, read> points: array<StrokePoint>;
@group(0) @binding(1) var<storage, read> strokes: array<Stroke>;

@fragment
fn fs_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let pos = position.xy;
  let uv = pos / scene.resolution;

  var minDis = 9999999.0f;
  let strokesCount = arrayLength(&strokes);
  for(var s = 0u; s < strokesCount; s+=1){
    let stroke = strokes[s];
    if (stroke.point_count < 2) {
        continue;
    }
    
    let p_min = stroke.aabb_min;
    let p_max = stroke.aabb_max;
    if (uv.x < p_min.x || uv.x > p_max.x || uv.y < p_min.y || uv.y > p_max.y) {
        continue;
    }

    let end_idx = stroke.point_idx + stroke.point_count - 1;
    for(var i = stroke.point_idx; i < end_idx; i+=1){
        let p1 = vec2f(points[i].x, points[i].y);
        let p2 = vec2f(points[i+1].x, points[i+1].y);
        let k = nearestK(uv, p1, p2);
        let q = mix(p1, p2, k);
        let dis = length(q - uv);
        minDis = min(minDis, dis);
    }
  }

  var color: f32;
  if(minDis < 0.01f) {color = 1.0f;}
  else {
    discard;
  }
  return vec4f(vec2f(color), 0f, 1f);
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

    // 清理所有资源
    cleanup() {
        // 销毁所有GPU资源
        this.resources.forEach(resource => {
            if (resource && typeof resource.destroy === 'function') {
                resource.destroy();
            }
        });
        this.resources.clear();
    }

    resize(width, height) {
        this.canvas.width = width;
        this.canvas.height = height;

        console.log(`set uniform resolution=${width},${height}`)
        const resolution = new Float32Array([width, height])

        if (!this.device) {
            console.warn("device未初始化")
            return
        }

        this.device.queue.writeBuffer(this._uniformBuffer, 0, resolution)

        if (this.context) {
            // TODO 这里需要重新渲染，但可能代码结构上不放在这里
        }
    }

    getUniformBindGroup() {
        return this._uniformBindGroup
    }

    // 开始渲染帧（创建编码器和渲染通道）
    beginFrame() {
        if (!this.inited) return

        this.currentEncoder = this.device.createCommandEncoder();
        this.beginRenderPass(this.context);
    }

    // 结束渲染帧（提交命令）
    endFrame() {
        if (!this.inited) return

        if (this.currentPass) {
            this.currentPass.end();
        }

        if (this.currentEncoder) {
            const commandBuffer = this.currentEncoder.finish();
            this.device.queue.submit([commandBuffer]);
        }

        this.currentEncoder = null;
        this.currentPass = null;
    }

    // 开始渲染通道
    beginRenderPass(context) {
        const canvasTexture = context.getCurrentTexture();
        const renderPassDescriptor = {
            colorAttachments: [{
                view: canvasTexture.createView(),
                loadOp: 'clear',
                storeOp: 'store',
                clearValue: { r: 0.1, g: 0.1, b: 0.1, a: 1.0 }
            }]
        };

        this.currentPass = this.currentEncoder.beginRenderPass(renderPassDescriptor);

        this.currentPass.setPipeline(this.sdfPipeline);
        this.currentPass.setBindGroup(1, this.getUniformBindGroup())
    }

    drawStrokes(bindGroup) {
        console.log(`bind group=${bindGroup}`);
        this.currentPass.setBindGroup(0, bindGroup);
        // vertex在shader内是硬编码的，对应3个顶点
        this.currentPass.draw(3);
    }
}
