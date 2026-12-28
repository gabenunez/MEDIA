package android.net

import android.os.Parcel

/** Minimal real Uri for local Media3 DataSpec tests, which otherwise hit Android stubs. */
internal class MediaTestUri : Uri() {
    override fun isHierarchical(): Boolean = true
    override fun isRelative(): Boolean = false
    override fun getScheme(): String = "https"
    override fun getSchemeSpecificPart(): String = "//media.test/video"
    override fun getEncodedSchemeSpecificPart(): String = "//media.test/video"
    override fun getAuthority(): String = "media.test"
    override fun getEncodedAuthority(): String = "media.test"
    override fun getUserInfo(): String? = null
    override fun getEncodedUserInfo(): String? = null
    override fun getHost(): String = "media.test"
    override fun getPort(): Int = -1
    override fun getPath(): String = "/video"
    override fun getEncodedPath(): String = "/video"
    override fun getQuery(): String? = null
    override fun getEncodedQuery(): String? = null
    override fun getFragment(): String? = null
    override fun getEncodedFragment(): String? = null
    override fun getPathSegments(): MutableList<String> = mutableListOf("video")
    override fun getLastPathSegment(): String = "video"
    override fun toString(): String = "https://media.test/video"
    override fun buildUpon(): Builder? = null
    override fun describeContents(): Int = 0
    override fun writeToParcel(dest: Parcel, flags: Int) = Unit
}
