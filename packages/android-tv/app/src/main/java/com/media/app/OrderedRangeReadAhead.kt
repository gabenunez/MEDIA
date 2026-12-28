package com.media.app

import java.io.IOException
import java.io.InterruptedIOException
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/**
 * Adjacent byte ranges are read in parallel with the current range.
 * Publish prefixes in order so the player never waits for the whole range,
 * and let the foreground resume from the first unread byte on failure.
 */
internal class OrderedRangeReadAhead(val length: Int) {
    private val lock = Object()
    private var buffer: ByteArray? = null
    private var available = 0
    private var finished = false
    private var abandoned = false

    /** Returns -1 if the producer stopped before producing the requested bytes. */
    @Throws(InterruptedIOException::class)
    fun read(position: Int, target: ByteArray, offset: Int, requested: Int): Int = synchronized(lock) {
        while (position >= available && !finished && !abandoned) {
            try {
                lock.wait()
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                throw InterruptedIOException("Canceled progressive read-ahead")
            }
        }
        if (abandoned || position >= available) return@synchronized -1
        val count = minOf(requested, available - position)
        buffer!!.copyInto(target, offset, position, position + count)
        count
    }

    fun abandon() = synchronized(lock) {
        abandoned = true
        buffer = null
        lock.notifyAll()
    }

    internal fun produce(readBytes: (ByteArray, Int, Int) -> Int) {
        try {
            if (synchronized(lock) { abandoned }) return
            val data = ByteArray(length)
            var written = 0
            while (written < data.size && !synchronized(lock) { abandoned }) {
                val count = readBytes(data, written, minOf(READ_BATCH_BYTES, data.size - written))
                if (count <= 0) return
                written += count
                synchronized(lock) {
                    if (abandoned) return
                    buffer = data
                    available = written
                    lock.notifyAll()
                }
            }
        } catch (_: IOException) {
            // Prefix bytes already published are usable. The caller retries
            // the missing tail synchronously using the normal source.
        } finally {
            finish()
        }
    }

    private fun finish() = synchronized(lock) {
        finished = true
        lock.notifyAll()
    }

    companion object {
        const val MAX_BYTES = 8 * 1024 * 1024
        /** Ranges queued behind the readable head. */
        const val MAX_PENDING_FETCHES = 2
        /** The readable head may still be in flight alongside both queued ranges. */
        const val MAX_BUFFERED_RANGES = MAX_PENDING_FETCHES + 1
        private const val READ_BATCH_BYTES = 64 * 1024
        private const val MAX_WORKERS = 8

        /**
         * Reserve heap for every cached or in-flight range. A seek can leave
         * up to three old connections occupied until their socket timeout, so
         * keep spare workers available instead of allocating threads per seek.
         */
        fun reservedBytes(chunkBytes: Long): Long {
            if (chunkBytes <= 0L) return 0L
            return minOf(chunkBytes, MAX_BYTES.toLong()) * MAX_BUFFERED_RANGES
        }

        private val workers = ThreadPoolExecutor(
            MAX_WORKERS,
            MAX_WORKERS,
            30L,
            TimeUnit.SECONDS,
            SynchronousQueue(),
            { task -> Thread(task, "MEDIA-range-ahead").apply { isDaemon = true } },
        ).apply {
            allowCoreThreadTimeOut(true)
        }

        fun start(length: Int, fetch: (OrderedRangeReadAhead) -> Unit): OrderedRangeReadAhead? {
            require(length in 1..MAX_BYTES)
            val range = OrderedRangeReadAhead(length)
            return try {
                workers.execute {
                    try {
                        fetch(range)
                    } finally {
                        range.finish()
                    }
                }
                range
            } catch (_: RejectedExecutionException) {
                null
            }
        }
    }
}
