package com.evorace.bet.ui

import com.google.android.filament.Engine
import com.google.android.filament.IndexBuffer
import com.google.android.filament.VertexBuffer
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Rich UV-mapped 3D primitive library for Filament PBR rendering.
 * Vertex layout (stride 36 bytes / 9 floats):
 *   POSITION (FLOAT3) @ 0
 *   TANGENTS (FLOAT4 quaternion) @ 12
 *   UV0      (FLOAT2) @ 28
 */
data class MeshGeometry(
    val vb: VertexBuffer,
    val ib: IndexBuffer
) {
    fun destroy(eng: Engine) {
        eng.destroyVertexBuffer(vb)
        eng.destroyIndexBuffer(ib)
    }
}

class ArenaMeshes3D(
    val cube: MeshGeometry,
    val bevelBox: MeshGeometry,
    val sphere: MeshGeometry,
    val cylinder: MeshGeometry,
    val cone: MeshGeometry,
    val quadXZ: MeshGeometry,
    val quadXY: MeshGeometry,
    val ring: MeshGeometry
) {
    fun destroy(eng: Engine) {
        cube.destroy(eng)
        bevelBox.destroy(eng)
        sphere.destroy(eng)
        cylinder.destroy(eng)
        cone.destroy(eng)
        quadXZ.destroy(eng)
        quadXY.destroy(eng)
        ring.destroy(eng)
    }

    companion object {
        private const val VERTEX_STRIDE_BYTES = 36

        fun build(eng: Engine): ArenaMeshes3D = ArenaMeshes3D(
            cube = buildCube(eng),
            bevelBox = buildBeveledBox(eng, chamfer = 0.085f),
            sphere = buildSphere(eng, stacks = 12, slices = 18),
            cylinder = buildCylinder(eng, segments = 14),
            cone = buildCone(eng, segments = 14),
            quadXZ = buildQuadXZ(eng),
            quadXY = buildQuadXY(eng),
            ring = buildRing(eng, segments = 24, innerRatio = 0.78f)
        )

        private fun buildCube(eng: Engine): MeshGeometry {
            val faces = arrayOf(
                // Front (+Z)
                UVFace(0f, 0f, 1f, 1f, 0f, 0f, -0.5f, -0.5f, 0.5f, 0.5f, -0.5f, 0.5f, 0.5f, 0.5f, 0.5f, -0.5f, 0.5f, 0.5f),
                // Back (-Z)
                UVFace(0f, 0f, -1f, -1f, 0f, 0f, 0.5f, -0.5f, -0.5f, -0.5f, -0.5f, -0.5f, -0.5f, 0.5f, -0.5f, 0.5f, 0.5f, -0.5f),
                // Right (+X)
                UVFace(1f, 0f, 0f, 0f, 0f, -1f, 0.5f, -0.5f, 0.5f, 0.5f, -0.5f, -0.5f, 0.5f, 0.5f, -0.5f, 0.5f, 0.5f, 0.5f),
                // Left (-X)
                UVFace(-1f, 0f, 0f, 0f, 0f, 1f, -0.5f, -0.5f, -0.5f, -0.5f, -0.5f, 0.5f, -0.5f, 0.5f, 0.5f, -0.5f, 0.5f, -0.5f),
                // Top (+Y)
                UVFace(0f, 1f, 0f, 1f, 0f, 0f, -0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, -0.5f, -0.5f, 0.5f, -0.5f),
                // Bottom (-Y)
                UVFace(0f, -1f, 0f, 1f, 0f, 0f, -0.5f, -0.5f, -0.5f, 0.5f, -0.5f, -0.5f, 0.5f, -0.5f, 0.5f, -0.5f, -0.5f, 0.5f)
            )
            val verts = FloatArray(faces.size * 4 * 9)
            val idx = ShortArray(faces.size * 6)
            var vi = 0
            var ii = 0
            val uvs = floatArrayOf(0f, 1f, 1f, 1f, 1f, 0f, 0f, 0f)
            faces.forEachIndexed { fIdx, f ->
                val bx = f.ny * f.tz - f.nz * f.ty
                val by = f.nz * f.tx - f.nx * f.tz
                val bz = f.nx * f.ty - f.ny * f.tx
                val q = tbnToQuat(f.tx, f.ty, f.tz, bx, by, bz, f.nx, f.ny, f.nz)
                val pts = floatArrayOf(f.x0, f.y0, f.z0, f.x1, f.y1, f.z1, f.x2, f.y2, f.z2, f.x3, f.y3, f.z3)
                for (k in 0 until 4) {
                    verts[vi++] = pts[k * 3]
                    verts[vi++] = pts[k * 3 + 1]
                    verts[vi++] = pts[k * 3 + 2]
                    verts[vi++] = q[0]
                    verts[vi++] = q[1]
                    verts[vi++] = q[2]
                    verts[vi++] = q[3]
                    verts[vi++] = uvs[k * 2]
                    verts[vi++] = uvs[k * 2 + 1]
                }
                val base = (fIdx * 4).toShort()
                idx[ii++] = base
                idx[ii++] = (base + 1).toShort()
                idx[ii++] = (base + 2).toShort()
                idx[ii++] = base
                idx[ii++] = (base + 2).toShort()
                idx[ii++] = (base + 3).toShort()
            }
            return uploadMesh(eng, verts, 24, idx)
        }

        /**
         * Beveled cube built from a slightly inset box plus sloped top/bottom/corner chamfers
         * so edges catch realistic specular highlights under tactical directional light & muzzle flashes.
         */
        private fun buildBeveledBox(eng: Engine, chamfer: Float): MeshGeometry {
            val builder = MeshBuilder()
            val a = 0.5f
            val b = 0.5f - chamfer

            // 6 flat inset main faces
            builder.addQuad(
                -b, -b, a,  b, -b, a,  b,  b, a, -b,  b, a,
                0f, 0f, 1f, 1f, 0f, 0f, 0.08f, 0.92f, 0.92f, 0.08f
            )
            builder.addQuad(
                b, -b, -a, -b, -b, -a, -b,  b, -a,  b,  b, -a,
                0f, 0f, -1f, -1f, 0f, 0f, 0.08f, 0.92f, 0.92f, 0.08f
            )
            builder.addQuad(
                a, -b,  b,  a, -b, -b,  a,  b, -b,  a,  b,  b,
                1f, 0f, 0f, 0f, 0f, -1f, 0.08f, 0.92f, 0.92f, 0.08f
            )
            builder.addQuad(
                -a, -b, -b, -a, -b,  b, -a,  b,  b, -a,  b, -b,
                -1f, 0f, 0f, 0f, 0f, 1f, 0.08f, 0.92f, 0.92f, 0.08f
            )
            builder.addQuad(
                -b,  a,  b,  b,  a,  b,  b,  a, -b, -b,  a, -b,
                0f, 1f, 0f, 1f, 0f, 0f, 0.08f, 0.92f, 0.92f, 0.08f
            )
            builder.addQuad(
                -b, -a, -b,  b, -a, -b,  b, -a,  b, -b, -a,  b,
                0f, -1f, 0f, 1f, 0f, 0f, 0.08f, 0.92f, 0.92f, 0.08f
            )

            // 12 beveled edge strips
            val invSqrt2 = 0.70710677f
            // Top 4 bevels
            builder.addQuad(-b, b, a, b, b, a, b, a, b, -b, a, b, 0f, invSqrt2, invSqrt2, 1f, 0f, 0f, 0f, 0.08f, 1f, 0f)
            builder.addQuad(b, b, -a, -b, b, -a, -b, a, -b, b, a, -b, 0f, invSqrt2, -invSqrt2, -1f, 0f, 0f, 0f, 0.08f, 1f, 0f)
            builder.addQuad(a, b, b, a, b, -b, b, a, -b, b, a, b, invSqrt2, invSqrt2, 0f, 0f, 0f, -1f, 0f, 0.08f, 1f, 0f)
            builder.addQuad(-a, b, -b, -a, b, b, -b, a, b, -b, a, -b, -invSqrt2, invSqrt2, 0f, 0f, 0f, 1f, 0f, 0.08f, 1f, 0f)
            // Bottom 4 bevels
            builder.addQuad(-b, -a, b, b, -a, b, b, -b, a, -b, -b, a, 0f, -invSqrt2, invSqrt2, 1f, 0f, 0f, 0f, 1f, 1f, 0.92f)
            builder.addQuad(b, -a, -b, -b, -a, -b, -b, -b, -a, b, -b, -a, 0f, -invSqrt2, -invSqrt2, -1f, 0f, 0f, 0f, 1f, 1f, 0.92f)
            builder.addQuad(a, -a, b, a, -a, -b, a, -b, -b, a, -b, b, invSqrt2, -invSqrt2, 0f, 0f, 0f, -1f, 0f, 1f, 1f, 0.92f)
            builder.addQuad(-a, -a, -b, -a, -a, b, -a, -b, b, -a, -b, -b, -invSqrt2, -invSqrt2, 0f, 0f, 0f, 1f, 0f, 1f, 1f, 0.92f)
            // Vertical 4 corner bevels
            builder.addQuad(b, -b, a, a, -b, b, a, b, b, b, b, a, invSqrt2, 0f, invSqrt2, invSqrt2, 0f, -invSqrt2, 0.92f, 0.92f, 1f, 0.08f)
            builder.addQuad(a, -b, -b, b, -b, -a, b, b, -a, a, b, -b, invSqrt2, 0f, -invSqrt2, -invSqrt2, 0f, -invSqrt2, 0.92f, 0.92f, 1f, 0.08f)
            builder.addQuad(-b, -b, -a, -a, -b, -b, -a, b, -b, -b, b, -a, -invSqrt2, 0f, -invSqrt2, -invSqrt2, 0f, invSqrt2, 0.92f, 0.92f, 1f, 0.08f)
            builder.addQuad(-a, -b, b, -b, -b, a, -b, b, a, -a, b, b, -invSqrt2, 0f, invSqrt2, invSqrt2, 0f, invSqrt2, 0.92f, 0.92f, 1f, 0.08f)

            return builder.build(eng)
        }

        private fun buildSphere(eng: Engine, stacks: Int, slices: Int): MeshGeometry {
            val vertCount = (stacks + 1) * (slices + 1)
            val verts = FloatArray(vertCount * 9)
            val idx = ShortArray(stacks * slices * 6)
            var vi = 0
            for (i in 0..stacks) {
                val v = i.toFloat() / stacks
                val phi = v * PI.toFloat()
                val y = cos(phi)
                val r = sin(phi)
                for (j in 0..slices) {
                    val u = j.toFloat() / slices
                    val theta = u * (2f * PI.toFloat())
                    val nx = r * cos(theta)
                    val nz = r * sin(theta)
                    val ny = y
                    var tx = -sin(theta)
                    var tz = cos(theta)
                    val tl = hypot(tx.toDouble(), tz.toDouble()).toFloat()
                    if (tl < 0.001f) { tx = 1f; tz = 0f } else { tx /= tl; tz /= tl }
                    val bx = ny * tz
                    val by = nz * tx - nx * tz
                    val bz = -ny * tx
                    val q = tbnToQuat(tx, 0f, tz, bx, by, bz, nx, ny, nz)
                    verts[vi++] = nx * 0.5f
                    verts[vi++] = ny * 0.5f
                    verts[vi++] = nz * 0.5f
                    verts[vi++] = q[0]
                    verts[vi++] = q[1]
                    verts[vi++] = q[2]
                    verts[vi++] = q[3]
                    verts[vi++] = u
                    verts[vi++] = v
                }
            }
            var ii = 0
            for (i in 0 until stacks) {
                for (j in 0 until slices) {
                    val a = (i * (slices + 1) + j).toShort()
                    val b = ((i + 1) * (slices + 1) + j).toShort()
                    val c = ((i + 1) * (slices + 1) + j + 1).toShort()
                    val d = (i * (slices + 1) + j + 1).toShort()
                    idx[ii++] = a; idx[ii++] = b; idx[ii++] = d
                    idx[ii++] = b; idx[ii++] = c; idx[ii++] = d
                }
            }
            return uploadMesh(eng, verts, vertCount, idx)
        }

        private fun buildCylinder(eng: Engine, segments: Int): MeshGeometry {
            val builder = MeshBuilder()
            val radius = 0.5f
            val h = 0.5f
            for (i in 0 until segments) {
                val a0 = (i.toFloat() / segments) * (2f * PI.toFloat())
                val a1 = ((i + 1).toFloat() / segments) * (2f * PI.toFloat())
                val c0 = cos(a0); val s0 = sin(a0)
                val c1 = cos(a1); val s1 = sin(a1)
                val u0 = i.toFloat() / segments
                val u1 = (i + 1).toFloat() / segments
                val am = (a0 + a1) * 0.5f
                val nx = cos(am); val nz = sin(am)
                val tx = -sin(am); val tz = cos(am)
                // Side quad
                builder.addQuad(
                    c0 * radius, -h, s0 * radius,
                    c1 * radius, -h, s1 * radius,
                    c1 * radius, h, s1 * radius,
                    c0 * radius, h, s0 * radius,
                    nx, 0f, nz, tx, 0f, tz, u0, 1f, u1, 0f
                )
                // Top cap triangle
                builder.addTri(
                    0f, h, 0f,
                    c1 * radius, h, s1 * radius,
                    c0 * radius, h, s0 * radius,
                    0f, 1f, 0f, 1f, 0f, 0f,
                    0.5f, 0.5f, 0.5f + c1 * 0.5f, 0.5f + s1 * 0.5f, 0.5f + c0 * 0.5f, 0.5f + s0 * 0.5f
                )
                // Bottom cap triangle
                builder.addTri(
                    0f, -h, 0f,
                    c0 * radius, -h, s0 * radius,
                    c1 * radius, -h, s1 * radius,
                    0f, -1f, 0f, 1f, 0f, 0f,
                    0.5f, 0.5f, 0.5f + c0 * 0.5f, 0.5f + s0 * 0.5f, 0.5f + c1 * 0.5f, 0.5f + s1 * 0.5f
                )
            }
            return builder.build(eng)
        }

        private fun buildCone(eng: Engine, segments: Int): MeshGeometry {
            val builder = MeshBuilder()
            val r = 0.5f
            val h = 0.5f
            val slope = 0.4472136f // sin(atan(0.5/1.0))
            val side = 0.8944272f
            for (i in 0 until segments) {
                val a0 = (i.toFloat() / segments) * (2f * PI.toFloat())
                val a1 = ((i + 1).toFloat() / segments) * (2f * PI.toFloat())
                val c0 = cos(a0); val s0 = sin(a0)
                val c1 = cos(a1); val s1 = sin(a1)
                val am = (a0 + a1) * 0.5f
                val nx = cos(am) * side
                val nz = sin(am) * side
                val tx = -sin(am); val tz = cos(am)
                builder.addTri(
                    c0 * r, -h, s0 * r,
                    c1 * r, -h, s1 * r,
                    0f, h, 0f,
                    nx, slope, nz, tx, 0f, tz,
                    i.toFloat() / segments, 1f, (i + 1).toFloat() / segments, 1f, (i + 0.5f) / segments, 0f
                )
                builder.addTri(
                    0f, -h, 0f,
                    c1 * r, -h, s1 * r,
                    c0 * r, -h, s0 * r,
                    0f, -1f, 0f, 1f, 0f, 0f,
                    0.5f, 0.5f, 0.5f + c1 * 0.5f, 0.5f + s1 * 0.5f, 0.5f + c0 * 0.5f, 0.5f + s0 * 0.5f
                )
            }
            return builder.build(eng)
        }

        private fun buildQuadXZ(eng: Engine): MeshGeometry {
            val builder = MeshBuilder()
            builder.addQuad(
                -0.5f, 0f, 0.5f,
                0.5f, 0f, 0.5f,
                0.5f, 0f, -0.5f,
                -0.5f, 0f, -0.5f,
                0f, 1f, 0f, 1f, 0f, 0f,
                0f, 1f, 1f, 0f
            )
            return builder.build(eng)
        }

        private fun buildQuadXY(eng: Engine): MeshGeometry {
            val builder = MeshBuilder()
            builder.addQuad(
                -0.5f, -0.5f, 0f,
                0.5f, -0.5f, 0f,
                0.5f, 0.5f, 0f,
                -0.5f, 0.5f, 0f,
                0f, 0f, 1f, 1f, 0f, 0f,
                0f, 1f, 1f, 0f
            )
            return builder.build(eng)
        }

        private fun buildRing(eng: Engine, segments: Int, innerRatio: Float): MeshGeometry {
            val builder = MeshBuilder()
            val outer = 0.5f
            val inner = outer * innerRatio
            for (i in 0 until segments) {
                val a0 = (i.toFloat() / segments) * (2f * PI.toFloat())
                val a1 = ((i + 1).toFloat() / segments) * (2f * PI.toFloat())
                val c0 = cos(a0); val s0 = sin(a0)
                val c1 = cos(a1); val s1 = sin(a1)
                builder.addQuad(
                    c0 * inner, 0f, s0 * inner,
                    c0 * outer, 0f, s0 * outer,
                    c1 * outer, 0f, s1 * outer,
                    c1 * inner, 0f, s1 * inner,
                    0f, 1f, 0f, 1f, 0f, 0f,
                    0f, 1f, 1f, 0f
                )
            }
            return builder.build(eng)
        }

        private class MeshBuilder {
            private val verts = ArrayList<Float>(512)
            private val indices = ArrayList<Short>(256)

            fun addQuad(
                x0: Float, y0: Float, z0: Float,
                x1: Float, y1: Float, z1: Float,
                x2: Float, y2: Float, z2: Float,
                x3: Float, y3: Float, z3: Float,
                nx: Float, ny: Float, nz: Float,
                tx: Float, ty: Float, tz: Float,
                u0: Float, v0: Float, u1: Float, v1: Float
            ) {
                val q = makeQuat(nx, ny, nz, tx, ty, tz)
                val base = (verts.size / 9).toShort()
                pushVert(x0, y0, z0, q, u0, v0)
                pushVert(x1, y1, z1, q, u1, v0)
                pushVert(x2, y2, z2, q, u1, v1)
                pushVert(x3, y3, z3, q, u0, v1)
                indices.add(base)
                indices.add((base + 1).toShort())
                indices.add((base + 2).toShort())
                indices.add(base)
                indices.add((base + 2).toShort())
                indices.add((base + 3).toShort())
            }

            fun addTri(
                x0: Float, y0: Float, z0: Float,
                x1: Float, y1: Float, z1: Float,
                x2: Float, y2: Float, z2: Float,
                nx: Float, ny: Float, nz: Float,
                tx: Float, ty: Float, tz: Float,
                u0: Float, v0: Float, u1: Float, v1: Float, u2: Float, v2: Float
            ) {
                val q = makeQuat(nx, ny, nz, tx, ty, tz)
                val base = (verts.size / 9).toShort()
                pushVert(x0, y0, z0, q, u0, v0)
                pushVert(x1, y1, z1, q, u1, v1)
                pushVert(x2, y2, z2, q, u2, v2)
                indices.add(base)
                indices.add((base + 1).toShort())
                indices.add((base + 2).toShort())
            }

            private fun pushVert(x: Float, y: Float, z: Float, q: FloatArray, u: Float, v: Float) {
                verts.add(x); verts.add(y); verts.add(z)
                verts.add(q[0]); verts.add(q[1]); verts.add(q[2]); verts.add(q[3])
                verts.add(u); verts.add(v)
            }

            private fun makeQuat(nx: Float, ny: Float, nz: Float, tx: Float, ty: Float, tz: Float): FloatArray {
                val nl = sqrt(nx * nx + ny * ny + nz * nz).coerceAtLeast(1e-6f)
                val nnx = nx / nl; val nny = ny / nl; val nnz = nz / nl
                val tl = sqrt(tx * tx + ty * ty + tz * tz).coerceAtLeast(1e-6f)
                val ntx = tx / tl; val nty = ty / tl; val ntz = tz / tl
                val bx = nny * ntz - nnz * nty
                val by = nnz * ntx - nnx * ntz
                val bz = nnx * nty - nny * ntx
                return tbnToQuat(ntx, nty, ntz, bx, by, bz, nnx, nny, nnz)
            }

            fun build(eng: Engine): MeshGeometry =
                uploadMesh(eng, verts.toFloatArray(), verts.size / 9, indices.toShortArray())
        }

        private data class UVFace(
            val nx: Float, val ny: Float, val nz: Float,
            val tx: Float, val ty: Float, val tz: Float,
            val x0: Float, val y0: Float, val z0: Float,
            val x1: Float, val y1: Float, val z1: Float,
            val x2: Float, val y2: Float, val z2: Float,
            val x3: Float, val y3: Float, val z3: Float
        )

        private fun uploadMesh(eng: Engine, verts: FloatArray, vertexCount: Int, indices: ShortArray): MeshGeometry {
            val vbBuf = ByteBuffer.allocateDirect(verts.size * 4).order(ByteOrder.nativeOrder())
            vbBuf.asFloatBuffer().put(verts)
            vbBuf.rewind()
            val vb = VertexBuffer.Builder()
                .vertexCount(vertexCount)
                .bufferCount(1)
                .attribute(VertexBuffer.VertexAttribute.POSITION, 0, VertexBuffer.AttributeType.FLOAT3, 0, VERTEX_STRIDE_BYTES)
                .attribute(VertexBuffer.VertexAttribute.TANGENTS, 0, VertexBuffer.AttributeType.FLOAT4, 12, VERTEX_STRIDE_BYTES)
                .attribute(VertexBuffer.VertexAttribute.UV0, 0, VertexBuffer.AttributeType.FLOAT2, 28, VERTEX_STRIDE_BYTES)
                .build(eng)
            vb.setBufferAt(eng, 0, vbBuf)

            val ibBuf = ByteBuffer.allocateDirect(indices.size * 2).order(ByteOrder.nativeOrder())
            ibBuf.asShortBuffer().put(indices)
            ibBuf.rewind()
            val ib = IndexBuffer.Builder()
                .indexCount(indices.size)
                .bufferType(IndexBuffer.Builder.IndexType.USHORT)
                .build(eng)
            ib.setBuffer(eng, ibBuf)
            return MeshGeometry(vb, ib)
        }

        private fun tbnToQuat(
            tx: Float, ty: Float, tz: Float,
            bx: Float, by: Float, bz: Float,
            nx: Float, ny: Float, nz: Float
        ): FloatArray {
            val m00 = tx; val m01 = bx; val m02 = nx
            val m10 = ty; val m11 = by; val m12 = ny
            val m20 = tz; val m21 = bz; val m22 = nz
            val trace = m00 + m11 + m22
            val qx: Float
            val qy: Float
            val qz: Float
            val qw: Float
            if (trace > 0f) {
                val s = 0.5f / sqrt(trace + 1f)
                qw = 0.25f / s
                qx = (m21 - m12) * s
                qy = (m02 - m20) * s
                qz = (m10 - m01) * s
            } else if (m00 > m11 && m00 > m22) {
                val s = 2f * sqrt(1f + m00 - m11 - m22)
                qw = (m21 - m12) / s
                qx = 0.25f * s
                qy = (m01 + m10) / s
                qz = (m02 + m20) / s
            } else if (m11 > m22) {
                val s = 2f * sqrt(1f + m11 - m00 - m22)
                qw = (m02 - m20) / s
                qx = (m01 + m10) / s
                qy = 0.25f * s
                qz = (m12 + m21) / s
            } else {
                val s = 2f * sqrt(1f + m22 - m00 - m11)
                qw = (m10 - m01) / s
                qx = (m02 + m20) / s
                qy = (m12 + m21) / s
                qz = 0.25f * s
            }
            val len = sqrt(qx * qx + qy * qy + qz * qz + qw * qw).coerceAtLeast(1e-6f)
            return floatArrayOf(qx / len, qy / len, qz / len, qw / len)
        }
    }
}
