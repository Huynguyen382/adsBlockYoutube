package com.ytpremium.shield

import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView

data class SearchSuggestionItem(
    val query: String,
    val isHistory: Boolean
)

class SearchSuggestionAdapter(
    private val onSelect: (String) -> Unit,
    private val onDeleteHistory: (String) -> Unit
) : RecyclerView.Adapter<SearchSuggestionAdapter.VH>() {

    private val items = mutableListOf<SearchSuggestionItem>()

    fun submitList(newItems: List<SearchSuggestionItem>) {
        items.clear()
        items.addAll(newItems)
        notifyDataSetChanged()
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
        val view = LayoutInflater.from(parent.context)
            .inflate(R.layout.item_search_suggestion, parent, false)
        return VH(view)
    }

    override fun onBindViewHolder(holder: VH, position: Int) {
        val item = items[position]
        holder.tvQuery.text = item.query
        holder.ivIcon.setImageResource(
            if (item.isHistory) R.drawable.ic_history else R.drawable.ic_search
        )
        holder.btnRemove.visibility = if (item.isHistory) View.VISIBLE else View.GONE
        holder.btnRemove.setOnClickListener {
            onDeleteHistory(item.query)
        }
        holder.itemView.setOnClickListener {
            onSelect(item.query)
        }
    }

    override fun getItemCount(): Int = items.size

    class VH(view: View) : RecyclerView.ViewHolder(view) {
        val ivIcon: ImageView = view.findViewById(R.id.ivSuggestionIcon)
        val tvQuery: TextView = view.findViewById(R.id.tvSuggestionQuery)
        val btnRemove: ImageButton = view.findViewById(R.id.btnRemoveSuggestion)
    }
}
