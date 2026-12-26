// SPDX-FileCopyrightText: 2026 azzinder
//
// SPDX-License-Identifier: AGPL-3.0-or-later

package eu.erevos.messenger.calls

/** How far our own small picture was taken from its corner: [x] to the left is below 0, [y] down above it. */
data class OwnSpot(val x: Float = 0f, val y: Float = 0f)

/**
 * Where our own small picture lies over a Session video call, as over Erevos's own
 * (app/lib/own-picture.ts, #279): it starts in the top corner, and a finger takes it anywhere above
 * the buttons, or over the whole screen where they leave no room for it, as on a phone on its side.
 *
 * [left] and [top] are where the picture is laid out, [buttons] where the buttons start, [edge] how
 * far from the edges it stays.
 */
class OwnPicture(
    private val left: Int, private val top: Int, private val width: Int, private val height: Int,
    private val screenWidth: Int, private val screenHeight: Int, private val buttons: Int, private val edge: Int,
) {
    /** The spot nearest to [spot] that shows the picture whole; its corner while the screen is not measured yet. */
    fun kept(spot: OwnSpot): OwnSpot {
        if (screenWidth <= 0 || screenHeight <= 0) return OwnSpot()
        val toLeft = minOf(0, edge - left)
        val toRight = maxOf(0, screenWidth - edge - width - left)
        val above = buttons - edge - height - top
        val down = if (above >= 0) above else maxOf(0, screenHeight - edge - height - top)
        return OwnSpot(spot.x.coerceIn(toLeft.toFloat(), toRight.toFloat()), spot.y.coerceIn(0f, down.toFloat()))
    }
}
