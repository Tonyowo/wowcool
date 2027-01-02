<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkContentHidden v-if="hidden && !isDeleted && !hideByPlugin" :rule="hidden" @reveal="reveal"/>
<div
	v-else-if="!muted && !hideByPlugin && !isDeleted"
	ref="rootEl"
	v-hotkey="keymap"
	:class="[$style.root, { [$style.reading]: standalone }]"
	tabindex="0"
	@keydown.enter.self.prevent.stop="toggleContent"
>
	<template v-if="appearNote.replyId && appearNote.reply && !appearNote.reply.isHidden && !appearNote.reply.deletedAt">
		<MkNoteSub v-for="ancestor in conversation ?? []" :key="ancestor.id" :class="$style.replyToMore" :note="ancestor"/>
		<div :class="$style.context">
			<button v-if="appearNote.reply.replyId && conversation == null" type="button" class="_button _link" :class="$style.conversationAction" :disabled="conversationLoading" :aria-busy="conversationLoading" @click="loadConversation">
				<i class="ti" :class="conversationError ? 'ti-refresh' : 'ti-messages'" aria-hidden="true"></i>
				{{ conversationLoading ? i18n.ts.loading : conversationError ? i18n.ts.retry : i18n.ts.loadConversation }}
			</button>
			<span v-else><i class="ti ti-arrow-back-up" aria-hidden="true"></i> {{ i18n.ts._communityContent.replyContext }}</span>
			<MkA class="_link" :to="replyLocation(appearNote.replyId, appearNote.id)">{{ i18n.ts._communityContent.viewParent }} <i class="ti ti-chevron-right" aria-hidden="true"></i></MkA>
		</div>
		<div v-if="conversationError" role="status" :class="$style.conversationError">{{ i18n.ts._viewFeedback.failed }}</div>
	</template>
	<MkNoteSub v-if="appearNote.replyId" :note="appearNote?.reply ?? null" :class="$style.replyTo"/>
	<div v-if="isRenote" :class="$style.renote">
		<i class="ti ti-repeat" :class="$style.renoteIcon" aria-hidden="true"></i>
		<span :class="$style.renoteText">
			<I18n :src="i18n.ts.renotedBy" tag="span">
				<template #user>
					<MkA v-user-preview="note.userId" :class="$style.renoteName" :to="userPage(note.user)">
						<MkUserName :user="note.user" :interactiveBadge="false"/>
					</MkA>
				</template>
			</I18n>
		</span>
		<div :class="$style.renoteInfo">
			<button ref="renoteTime" class="_button" :class="$style.renoteTime" :aria-label="i18n.ts.renoteDetails" @click.stop="showRenoteMenu()">
				<i v-if="isMyRenote" class="ti ti-dots" style="margin-right: 4px;"></i>
				<MkTime :time="note.createdAt" mode="post"/>
			</button>
			<span v-if="note.visibility !== 'public'" style="margin-left: 0.5em;" :title="audienceLabel(note.privateAudience ?? note.visibility)">
				<i class="ti" :class="audienceIcon[note.privateAudience ?? note.visibility]" :aria-label="audienceLabel(note.privateAudience ?? note.visibility)"></i>
			</span>
			<span v-if="!note.privateAudience && note.localOnly && instance.federation !== 'none'" style="margin-left: 0.5em;" :title="i18n.ts._visibility['disableFederation']"><i class="ti ti-rocket-off"></i></span>
		</div>
	</div>
	<div v-if="appearNote.deletedAt || appearNote.isHidden || (isRenote && note.renote == null)" :class="$style.deleted">
		<i class="ti ti-info-circle" aria-hidden="true"></i> {{ missingNoteLabel(appearNote) }}
	</div>
	<template v-else>
		<article :class="$style.note" @contextmenu.stop="onContextmenu">
			<header :class="$style.noteHeader">
				<MkAvatar :class="$style.noteHeaderAvatar" :user="appearNote.user" indicator link preview/>
				<div :class="$style.noteHeaderBody">
					<div>
						<MkUserName :class="$style.noteHeaderName" :nowrap="false" :user="appearNote.user" link/>
						<span v-if="appearNote.user.isBot" :class="$style.isBot">bot</span>
						<div :class="$style.noteHeaderInfo">
							<span v-if="appearNote.visibility !== 'public'" style="margin-left: 0.5em;" :title="audienceLabel(appearNote.privateAudience ?? appearNote.visibility)">
								<i class="ti" :class="audienceIcon[appearNote.privateAudience ?? appearNote.visibility]" :aria-label="audienceLabel(appearNote.privateAudience ?? appearNote.visibility)"></i>
							</span>
							<span v-if="!appearNote.privateAudience && appearNote.localOnly && instance.federation !== 'none'" style="margin-left: 0.5em;" :title="i18n.ts._visibility['disableFederation']"><i class="ti ti-rocket-off"></i></span>
						</div>
					</div>
					<div :class="$style.noteHeaderAccount">
						<div :class="$style.noteHeaderUsername">
							<MkAcct :user="appearNote.user"/>
						</div>
					</div>
					<MkInstanceTicker v-if="showTicker" :host="appearNote.user.host" :instance="appearNote.user.instance"/>
				</div>
				<button v-if="standalone" ref="menuButton" class="_button" :class="$style.menu" :aria-label="i18n.ts.more" aria-haspopup="menu" @click.stop="showMenu()">
					<i class="ti ti-dots"></i>
				</button>
			</header>
			<div :class="$style.noteContent" data-note-body :data-visitor-note-body="visitorPage ? note.id : undefined" :tabindex="visitorPage ? -1 : undefined">
				<div v-if="hasCw" :class="$style.cw">
					<span v-if="episodeWarning">{{ i18n.ts._watchlist.ahead }} </span>
					<Mfm
						v-else-if="appearNote.cw != ''"
						:text="appearNote.cw ?? ''"
						:author="appearNote.user"
						:nyaize="'respect'"
						:enableEmojiMenu="true"
						:enableEmojiMenuReaction="true"
					/>
					<MkCwButton v-model="showContent" :text="appearNote.text" :renote="appearNote.renote" :files="appearNote.files" :poll="appearNote.poll"/>
				</div>
				<div v-show="!hasCw || showContent" data-preview-scope data-reading-body>
					<span v-if="appearNote.isHidden" style="opacity: 0.5">({{ i18n.ts.private }})</span>
					<Mfm
						v-if="appearNote.text && parsed?.length"
						:parsedNodes="parsed"
						:paragraphSpacing="standalone"
						:text="appearNote.text"
						:author="appearNote.user"
						:nyaize="'respect'"
						:emojiUrls="appearNote.emojis"
						:enableEmojiMenu="true"
						:enableEmojiMenuReaction="true"
						class="_selectable"
					/>
					<div v-if="translating || translation" :class="$style.translation">
						<MkLoading v-if="translating" mini/>
						<div v-else-if="translation">
							<b>{{ i18n.tsx.translatedFrom({ x: translation.sourceLang }) }}: </b>
							<Mfm :text="translation.text" :author="appearNote.user" :nyaize="'respect'" :emojiUrls="appearNote.emojis" class="_selectable"/>
						</div>
					</div>
					<div v-if="editorialLinks.length && (!hasCw || showContent)" :class="$style.editorialSources" class="_selectable">
						<div v-for="source in editorialLinks" :key="source.url">{{ source.label }}：<MkLink :url="source.url" :class="$style.sourceLink">{{ source.host }}</MkLink></div>
					</div>
					<div v-if="(editorialTopics.length || workSearch) && (!hasCw || showContent)" :class="$style.editorialTopics">
						<Mfm v-if="otherTopics.length" :text="appearNote.text ?? ''" :parsedNodes="otherTopics" :author="appearNote.user"/>
						<XNewsTopic v-if="inlineTopic" :key="inlineTopic" :tag="inlineTopic" compact/>
						<MkA v-if="workSearch" class="_link" :class="$style.workSearch" :to="workSearch">
							<i class="ti ti-search" aria-hidden="true"></i> {{ i18n.ts._communityGuide.findWork }}<span class="_nowrap">· {{ searchTerm }}</span>
						</MkA>
					</div>
					<div v-if="(!hasCw || showContent) && appearNote.files && appearNote.files.length > 0">
						<MkMediaList ref="galleryEl" :prioritizeCover="standalone" :class="$style.gallery" :mediaList="appearNote.files" :user="appearNote.user"/>
					</div>
					<MkPoll
						v-if="appearNote.poll"
						:readOnly="archived || appearNote.canFederate"
						:noteId="appearNote.id"
						:multiple="appearNote.poll.multiple"
						:expiresAt="appearNote.poll.expiresAt"
						:choices="$appearNote.pollChoices"
						:author="appearNote.user"
						:emojiUrls="appearNote.emojis"
						:class="$style.poll"
					/>
					<div v-if="previews.length && (!hasCw || showContent)" data-inline-previews>
						<template v-for="{ link, path, leadImage } in previews" :key="link">
							<MkWorkCard v-if="path" :path="path" :data-preview-url="link" @available="previewReady(link, $event)"/>
							<MkUrlPreview v-else :url="link" :leadImage="leadImage" compact detail style="margin-top: 8px;"/>
						</template>
					</div>
					<MkWorkCard v-if="relatedWork && publicNews" :key="relatedWork.id" :path="'/works/' + relatedWork.id" :match="relatedWork"/>
					<div v-if="appearNote.renoteId && (!hasCw || showContent)" :class="$style.quote"><MkNoteSimple :key="appearNote.renoteId" :note="appearNote.renote ?? null" quote/></div>
				</div>
				<span v-if="appearNote.channel && !inChannel" :class="$style.channel"><i class="ti ti-device-tv"></i> {{ appearNote.channel.name }}</span>
			</div>
			<footer>
				<div :class="$style.noteFooterInfo">
					<MkTime v-if="standalone && !isRenote" :time="appearNote.createdAt" mode="postDetail"/>
					<MkA v-else :to="notePage(appearNote)">
						<MkTime :time="appearNote.createdAt" mode="postDetail"/>
					</MkA>
					<span v-if="appearNoteIsEdited" :class="$style.noteFooterEdited">· {{ i18n.ts.edited }}</span>
				</div>
				<MkReactionsViewer
					v-if="!archived && appearNote.reactionAcceptance !== 'likeOnly' && Object.keys(extraReactions).length > 0"
					:class="[$style.chips, { [$style.standard]: prefer.s.reactionsDisplaySize === 'medium' }]"
					:reactions="extraReactions"
					:reactionEmojis="$appearNote.reactionEmojis"
					:myReaction="$appearNote.myReaction"
					:noteId="appearNote.id"
				/>

				<div :class="$style.footer">
					<span v-if="archived" :class="$style.archive">{{ i18n.ts._communityViewing.archive }} · {{ i18n.ts._communityViewing.readOnly }}</span>
					<button v-if="!archived" class="_button" :class="$style.footerButton" :aria-label="i18n.ts._community.comment" aria-haspopup="dialog" @click="reply(undefined, $event.currentTarget)">
						<i class="ti ti-message-circle"></i><span :class="$style.actionLabel">{{ i18n.ts._community.comment }}</span>
						<p v-if="!standalone && commentCount > 0" :class="$style.footerButtonCount">{{ commentCount > 999 ? '999+' : number(commentCount) }}</p>
					</button>
					<button
						v-if="!archived && canRenote"
						ref="renoteButton"
						class="_button"
						:class="$style.footerButton"
						:aria-label="i18n.ts._community.reposts" aria-haspopup="menu" @click="renote()"
					>
						<i class="ti ti-repeat"></i><span :class="$style.actionLabel">{{ i18n.ts._community.reposts }}</span>
						<p v-if="!standalone && repostCount > 0" :class="$style.footerButtonCount">{{ repostCount > 999 ? '999+' : number(repostCount) }}</p>
					</button>
					<button
						v-if="!archived"
						ref="likeButton" class="_button" :class="[$style.footerButton, { [$style.liked]: liked, [$style.reacted]: selectedEmoji }]"
						:aria-label="reactionLabel" :title="reactionLabel" :aria-pressed="!!$appearNote.myReaction" :disabled="likePending" :aria-busy="likePending"
						:aria-keyshortcuts="appearNote.reactionAcceptance === 'likeOnly' ? undefined : 'Alt+ArrowDown'"
						@pointerdown="startHold" @pointermove="moveHold" @pointerup="cancelHold" @pointercancel="cancelHold" @pointerleave="cancelHold"
						@keydown.alt.down.stop.prevent="reactionMenu()" @contextmenu.stop.prevent="reactionMenu($event)"
						@touchend="endTouch" @click="clickLike($event)"
					>
						<template v-if="selectedEmoji">
							<MkReactionIcon :class="$style.currentEmoji" :reaction="selectedEmoji"/>
							<span :class="$style.actionLabel">{{ i18n.ts._communityContent.changeReaction }}</span>
						</template>
						<template v-else>
							<i aria-hidden="true" class="ti" :class="liked ? 'ti-heart-filled' : 'ti-heart'"></i>
							<span :class="$style.actionLabel">{{ i18n.ts._community.like }}</span>
							<span v-if="likeCount > 0" :class="$style.footerButtonCount">{{ likeCount > 999 ? '999+' : number(likeCount) }}</span>
						</template>
					</button>
					<button
						v-if="$i"
						ref="bookmark" v-observe-favorite="appearNote.id" :class="[$style.footerButton, { [$style.saved]: saved }]" class="_button" type="button"
						:aria-label="saved == null ? i18n.ts._communityContent.favoriteUnknown : saved ? i18n.ts._community.savedPrivate : i18n.ts._community.savePrivate" :aria-pressed="saved"
						:disabled="saving" :aria-busy="saving" :title="i18n.ts._communityContent.collectionHint" aria-keyshortcuts="Alt+ArrowDown"
						@pointerdown="startHold($event, true)" @pointermove="moveHold" @pointerup="cancelHold" @pointercancel="cancelHold" @pointerleave="cancelHold"
						@touchend="endTouch" @contextmenu.stop.prevent="bookmarkMenu" @keydown.alt.down.stop.prevent="clip()"
						@click.stop="clickBookmark($event, saveNote)"
					>
						<MkFavoriteIcon :saved="saved"/>
						<span v-if="standalone" :class="$style.actionLabel">{{ saved ? i18n.ts._portfolio.savedOne : i18n.ts.favorite }}</span>
					</button>
					<button v-if="$i && prefer.s.showClipButtonInNoteFooter" ref="clipButton" class="_button" :class="[$style.footerButton, $style.clipShortcut]" :aria-label="i18n.ts.clip" @click.stop="clip()">
						<i class="ti ti-folder-heart"></i>
					</button>
					<button v-if="!standalone" ref="menuButton" class="_button" :class="$style.footerButton" :aria-label="i18n.ts.more" aria-haspopup="menu" @click.stop="showMenu()">
						<i class="ti ti-dots"></i>
					</button>
				</div>
			</footer>
		</article>
		<p v-if="episodeCollapsed" class="_margin">{{ i18n.ts._communityEvent.episodeGuard }}</p>
		<template v-else>
			<div ref="interactionBar" :class="[$style.tabs, { [$style.single]: commentsOnly }]">
				<strong v-if="commentsOnly" :class="$style.tab">
					{{ standalone ? i18n.ts._community.comment : i18n.ts._communityContent.allComments }}<span v-if="commentCount > 0" :class="$style.tabCount">{{ number(commentCount) }}</span>
				</strong>
				<button v-else class="_button" :aria-pressed="tab === 'replies'" :class="[$style.tab, { [$style.tabActive]: tab === 'replies' }]" @click="tab = 'replies'">
					<i class="ti ti-message-circle" aria-hidden="true"></i> {{ standalone ? i18n.ts._community.comment : i18n.ts._communityContent.allComments }}<span v-if="commentCount > 0" :class="$style.tabCount">{{ number(commentCount) }}</span>
				</button>
				<button v-if="repostCount > 0 || tab === 'renotes'" class="_button" :aria-pressed="tab === 'renotes'" :class="[$style.tab, { [$style.tabActive]: tab === 'renotes' }]" @click="tab = 'renotes'"><i class="ti ti-repeat"></i> {{ standalone ? i18n.ts._community.reposts : i18n.ts._communityContent.repostList }}<span v-if="repostCount > 0" :class="$style.tabCount">{{ number(repostCount) }}</span></button>
				<button v-if="$appearNote.reactionCount > 0 || tab === 'reactions'" class="_button" :aria-pressed="tab === 'reactions'" :class="[$style.tab, { [$style.tabActive]: tab === 'reactions' }]" @click="tab = 'reactions'">
					<template v-if="likeCount || !emojiCount">
						{{ i18n.ts._community.like }}<span v-if="likeCount" :class="$style.tabCount">{{ number(likeCount) }}</span>
					</template>
					<span v-if="likeCount && emojiCount" aria-hidden="true"> · </span>
					<template v-if="emojiCount">
						{{ i18n.ts.emoji }}<span :class="$style.tabCount">{{ number(emojiCount) }}</span>
					</template>
				</button>
				<div v-if="tab === 'replies' && showFilters" :class="$style.commentFilters">
					<label v-if="commentCount > 1 || commentOrder !== 'newest' || authorOnly" :class="$style.sort">
						<select v-model="commentOrder" :aria-label="i18n.ts.sort" @keydown.stop>
							<option v-for="order in commentOrders" :key="order" :value="order">{{ order === 'hot' ? i18n.ts._communityContent.hot : i18n.ts._community[order] }}</option>
						</select>
						<i class="ti ti-chevron-down" aria-hidden="true"></i>
					</label>
					<button class="_button" :aria-pressed="authorOnly" @click="authorOnly = !authorOnly"><i class="ti ti-user-star" aria-hidden="true"></i> {{ i18n.ts._community.authorOnly }}</button>
				</div>
			</div>
			<div>
				<div v-if="openedComments" v-show="tab === 'replies'">
					<small v-if="commentOrder === 'hot'" :class="$style.hotHint">{{ i18n.ts._communityContent.hotHint }}</small>
					<section v-if="commentId" v-show="!authorOnly" ref="targetEl" :class="$style.located" :aria-label="i18n.ts._communityContent.locatedReply">
						<div :class="$style.context">
							<strong>{{ i18n.ts._communityContent.locatedReply }}</strong>
							<MkA v-if="located" class="_link" :to="resumeReplyId ? '/notes/' + resumeReplyId : notePage(located)">{{ i18n.ts._communityContent.viewComment }}</MkA>
						</div>
						<MkError v-if="targetError" @retry="loadTarget()"/>
						<MkLoading v-else-if="located === undefined"/>
						<MkCommentThread v-else-if="located" :key="located.id + ':' + commentOrder" :inactive="authorOnly" :note="located" :resumeReplyId="resumeReplyId" :postAuthorId="appearNote.userId" :popular="commentOrder === 'hot'" :oldestFirst="commentOrder === 'oldest'"/>
						<div v-else :class="$style.context">{{ i18n.ts._communityContent.replyMissing }}</div>
					</section>
					<MkCommentThread v-if="authorOnly" :key="commentOrder" :excludedId="located === null ? commentId : undefined" :resumeReplyId="resumeReplyId" :popular="commentOrder === 'hot'" :note="appearNote" :postAuthorId="appearNote.userId" :oldestFirst="commentOrder === 'oldest'" authorOnly/>
					<div v-if="openedAll && loadComments" v-show="!authorOnly">
						<MkPagination :key="commentOrder" :paginator="repliesPaginator" :forceDisableInfiniteScroll="true">
							<template #empty>
								<MkCommentThread v-if="pinnedReply && pinnedReply.id !== commentId" :key="pinnedReply.id" :inactive="authorOnly" :note="pinnedReply" :postAuthorId="appearNote.userId" :popular="commentOrder === 'hot'" :oldestFirst="commentOrder === 'oldest'"/>
								<span v-else-if="commentId" hidden></span>
								<div v-else-if="archived" :class="$style.deleted">{{ i18n.ts._communityViewing.archivedEmpty }}</div>
								<div v-else :class="$style.startDiscussion">
									<span :class="$style.emptyDiscussion" role="status">{{ i18n.ts._communityContent.firstComment }}</span>
									<XNewsTopic v-if="standalone && relatedTopic && !inlineTopic" :key="relatedTopic" :tag="relatedTopic"/>
									<MkA v-else-if="!standalone && relatedTopic" class="_link" :to="topicPath(relatedTopic)">#{{ relatedTopic }} · {{ i18n.ts._communityContent.discussion }}</MkA>
								</div>
							</template>
							<template #default="{ items }">
								<MkCommentThread v-for="(comment, index) in discussionComments(items, commentOrder === 'hot', pinnedReply, commentId)" :key="comment.id" :preview="index === 0 && !commentId" :popular="commentOrder === 'hot'" :inactive="authorOnly" :note="comment" :postAuthorId="appearNote.userId" :oldestFirst="commentOrder === 'oldest'"/>
							</template>
						</MkPagination>
					</div>
					<div v-if="!standalone && !archived" :class="$style.quickComment">
						<button class="_button" aria-haspopup="dialog" @click="reply(undefined, $event.currentTarget)"><i class="ti ti-message-circle" aria-hidden="true"></i> {{ i18n.ts._community.writeComment }}</button>
					</div>
				</div>
				<div v-if="tab === 'renotes'" :class="$style.tab_renotes">
					<MkPagination :paginator="renotesPaginator" :pullToRefresh="false" :forceDisableInfiniteScroll="true">
						<template #default="{ items }">
							<div :class="$style.participants">
								<div v-for="item in items" :key="item.id" :class="$style.repost">
									<MkA :to="userPage(item.user)" :class="$style.repostAuthor">
										<MkAvatar :user="item.user" :class="$style.repostAvatar" indicator/>
										<div :class="$style.repostName">
											<MkUserName :user="item.user" :interactiveBadge="false"/>
											<MkAcct :user="item.user"/>
										</div>
									</MkA>
									<div :class="$style.repostMeta">
										<MkA v-if="!item.isHidden && !item.deletedAt && !Misskey.note.isPureRenote(item)" :class="$style.quoteLink" :to="notePage(item)">
											{{ i18n.ts.quote }} <i class="ti ti-chevron-right" aria-hidden="true"></i>
										</MkA>
										<span v-else-if="!item.isHidden && !item.deletedAt">{{ i18n.ts._communityViewing.directRepost }}</span>
										<MkTime :time="item.createdAt" mode="post"/>
									</div>
								</div>
							</div>
						</template>
					</MkPagination>
				</div>
				<div v-else-if="tab === 'reactions'" :class="$style.tab_reactions">
					<div v-if="reactionTypes.length > 1" :class="$style.reactionTabs">
						<button class="_button" :class="$style.reactionTab" :aria-pressed="reactionTabType === null" @click="reactionTabType = null">{{ i18n.ts.all }}</button>
						<button v-for="reaction in reactionTypes" :key="reaction" :class="$style.reactionTab" :aria-pressed="reactionTabType === reaction" :aria-label="getEmojiNameFromReaction(reaction) + ' · ' + $appearNote.reactions[reaction]" class="_button" @click="reactionTabType = reaction">
							<MkReactionIcon :reaction="reaction" :emojiUrl="$appearNote.reactionEmojis?.[getEmojiNameFromReaction(reaction)]"/>
							<span style="margin-left: 4px;">{{ $appearNote.reactions[reaction] }}</span>
						</button>
					</div>
					<MkPagination v-if="reactionTypes.length" :key="reactionTabType ?? 'all'" :paginator="reactionsPaginator" :pullToRefresh="false" :forceDisableInfiniteScroll="true">
						<template #default="{ items }">
							<div :class="$style.participants">
								<MkA v-for="item in items" :key="item.id" :to="userPage(item.user)">
									<MkUserCardMini :user="item.user" :withChart="false">
										<template #trailing><MkReactionIcon :reaction="item.type" :emojiUrl="$appearNote.reactionEmojis?.[getEmojiNameFromReaction(item.type)]"/></template>
									</MkUserCardMini>
								</MkA>
							</div>
						</template>
					</MkPagination>
					<MkResult v-else type="empty" emptyIcon="ti-heart"/>
				</div>
			</div>
		</template>
	</template>
</div>
<div v-else-if="isDeleted && !hideByPlugin" :class="$style.deleted" role="status">{{ i18n.ts.deletedNote }}</div>
<div v-else-if="muted" class="_panel" :class="$style.muted" @click="muted = false">
	<I18n :src="i18n.ts.userSaysSomething" tag="small">
		<template #name>
			<MkA v-user-preview="appearNote.userId" :to="userPage(appearNote.user)">
				<MkUserName :user="appearNote.user" :interactiveBadge="false"/>
			</MkA>
		</template>
	</I18n>
</div>
</template>

<script lang="ts" setup>
import { useEpisodeWarning } from '@/composables/use-watchlist.js';
import { inject, provide, ref, shallowRef, useTemplateRef, markRaw, computed, watch, onActivated, onDeactivated, onBeforeUnmount } from 'vue';
import * as Misskey from 'misskey-js';
import * as os from '@/os.js';
import { normalizeReaction, noteEvents } from '@/composables/use-note-capture.js';
import { useNote } from '@/composables/use-note.js';
import { prefer } from '@/preferences.js';
import { useStream } from '@/stream.js';
import { useGlobalEvent } from '@/events.js';
import MkContentHidden from '@/components/MkContentHidden.vue';
import { useTemporaryHide } from '@/utility/temporary-hide.js';
import { instance } from '@/instance.js';
import { missingNoteLabel } from '@/utility/archived-content.js';
import { audienceLabel, audienceIcon } from '@/utility/audience-label.js';
import { i18n } from '@/i18n.js';
import { parseEpisode } from '@/utility/watchlist.js';
import { userPage } from '@@/js/user.js';
import { getEmojiNameFromReaction } from '@@/js/emoji-name.js';
import { notePage } from '@@/js/note.js';
import { Paginator } from '@/utility/paginator.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import number from '@/filters/number.js';
import { $i } from '@/i.js';
import MkFavoriteIcon from '@/components/MkFavoriteIcon.vue';
import { useNoteFavorite, vObserveFavorite } from '@/composables/use-note-favorite.js';
import { DI } from '@/di.js';
import type { Keymap } from '@/utility/hotkey.js';

// コンポーネント外部の依存関係
import { discussionComments, replyLocation } from '@/utility/community-content.js';
import { topicName, topicPath } from '@/utility/community-topics.js';
import { discussionTopic, editorialTitle, editorialSearchFallback, editorialSearchTerm, exactEditorialWork, exactSeasonWork, newsSeason } from '@/utility/work-path.js';
import XNewsTopic from './MkNoteDetailed.topic.vue';
import MkCommentThread from '@/components/MkCommentThread.vue';
import MkNoteSub from '@/components/MkNoteSub.vue';
import MkNoteSimple from '@/components/MkNoteSimple.vue';
import MkReactionsViewer from '@/components/MkReactionsViewer.vue';
import MkMediaList from '@/components/MkMediaList.vue';
import MkCwButton from '@/components/MkCwButton.vue';
import MkPoll from '@/components/MkPoll.vue';
import MkWorkCard from '@/components/MkWorkCard.vue';
import MkLink from '@/components/MkLink.vue';
import MkUrlPreview from '@/components/MkUrlPreview.vue';
import MkInstanceTicker from '@/components/MkInstanceTicker.vue';
import MkUserCardMini from '@/components/MkUserCardMini.vue';
import MkPagination from '@/components/MkPagination.vue';
import MkReactionIcon from '@/components/MkReactionIcon.vue';

const props = withDefaults(defineProps<{
	note: Misskey.entities.Note;
	visitorPage?: boolean;
	standalone?: boolean;
	commentId?: string;
	resumeReplyId?: string;
	initialTab?: 'replies' | 'renotes' | 'reactions';
}>(), {
	initialTab: 'replies',
});

// 周辺コンテキストのインジェクト
const inChannel = inject(DI.inChannel, null);

// Template Refsの定義
const rootEl = useTemplateRef('rootEl');
const menuButton = useTemplateRef('menuButton');
const renoteButton = useTemplateRef('renoteButton');
const renoteTime = useTemplateRef('renoteTime');
const likeButton = useTemplateRef('likeButton');
const bookmark = useTemplateRef('bookmark');
const clipButton = useTemplateRef('clipButton');
const galleryEl = useTemplateRef('galleryEl');

// コンポーサブルの呼び出し
const {
	note,
	appearNote,
	$appearNote,
	prepareRefresh,
	hideByPlugin,
	isRenote,
	showContent,
	archived,
	isDeleted,
	translating,
	translation,
	muted,
	canRenote,
	isMyRenote,
	parsed,
	previews, previewReady, editorialTopics, editorialLinks,
	showTicker,

	// 関数群
	renote,
	reply,
	react,
	reactViaMfmEmoji,
	liked, likePending, likeCount, extraReactions, startHold, moveHold, cancelHold, endTouch, clickLike, clickBookmark, bookmarkMenu, reactionMenu,
	onContextmenu,
	showMenu,
	clip,
	showRenoteMenu,
	blur,
} = useNote(props, {
	rootEl,
	menuButton,
	renoteButton,
	renoteTime,
	reactButton: likeButton,
	bookmark,
	clipButton,
}, {
	forceCapture: true,
	commentOnPost: true,
});
const { hidden, reveal } = useTemporaryHide(() => note);

const visible = computed(() => !hidden.value && !muted.value && !hideByPlugin && !isDeleted.value && !appearNote.deletedAt && !appearNote.isHidden && !(isRenote && !note.renote));

const episodeWarning = useEpisodeWarning(() => appearNote.tags, showContent);
const hasCw = computed(() => episodeWarning.value || appearNote.cw != null);
const episodeCollapsed = computed(() => hasCw.value && !showContent.value && appearNote.tags?.some(tag => parseEpisode(tag)));
const publicNews = computed(() => $i && !archived.value && visible.value && !appearNote.user.host && appearNote.user.verification?.kind === 'official' &&
	appearNote.visibility === 'public' && !appearNote.replyId && !appearNote.renoteId && !appearNote.channelId &&
	!appearNote.hasReplyVisibleContent && !hasCw.value && !appearNote.tags?.some(tag => /_ep\d+$/iu.test(tag)));
const articleTitle = computed(() => publicNews.value && appearNote.text ? editorialTitle(appearNote.user.username, appearNote.text) : null);
const relatedTopic = computed(() => {
	const tag = publicNews.value && discussionTopic(appearNote.tags ?? [], articleTitle.value?.query, appearNote.text ?? '');
	return tag ? topicName(tag) : null;
});
const inlineTopic = computed(() => {
	const tag = relatedTopic.value;
	return props.standalone && tag && editorialTopics.value.some(node => node.type === 'hashtag' && topicName(node.props.hashtag) === tag) ? tag : null;
});
// Keep the subscription next to its target, even when the source has the tags in reverse order.
const otherTopics = computed(() => inlineTopic.value ? editorialTopics.value.filter(node =>
	node.type !== 'hashtag' || topicName(node.props.hashtag) !== inlineTopic.value) : editorialTopics.value);
const searchTerm = computed(() => publicNews.value && appearNote.text
	? editorialSearchTerm(articleTitle.value?.query ?? relatedTopic.value, appearNote.text) ?? editorialSearchFallback(appearNote.text, appearNote.tags ?? []) : null);
const candidate = computed<ReturnType<typeof editorialTitle> | ReturnType<typeof newsSeason>>(() => {
	if (!publicNews.value || prefer.r.dataSaver.value.disableUrlPreview || !props.standalone || !appearNote.text || appearNote.text.includes(window.location.origin + '/works/')) return null;
	if (previews.value.length >= 3) return null;
	return articleTitle.value ?? newsSeason(appearNote.user.username, appearNote.text, relatedTopic.value);
});
const relatedWork = ref<Misskey.entities.WorksSearchResponse[number]>();
// Keep search available for manual lookup and missing-title requests.
const searchingWork = ref(false);
watch(candidate, async (query, _, cleanup) => {
	relatedWork.value = undefined;
	searchingWork.value = !!query;
	if (!query) return;
	const controller = new AbortController();
	const timer = window.setTimeout(() => {
		searchingWork.value = false;
		controller.abort();
	}, 8000);
	cleanup(() => {
		window.clearTimeout(timer);
		controller.abort();
	});
	try {
		const rows = await misskeyApi('works/search', { query: query.query, category: query.category, limit: 2 }, undefined, controller.signal);
		if (controller.signal.aborted) return;
		relatedWork.value = 'seasonTag' in query ? exactSeasonWork(query, rows) : exactEditorialWork(query, rows, appearNote.text ?? '');
	} catch {
		// Preserve the article and its search link when the catalogue is unavailable.
	} finally {
		if (!controller.signal.aborted) searchingWork.value = false;
		window.clearTimeout(timer);
	}
}, { immediate: true });
const workSearch = computed(() => {
	if (searchingWork.value || relatedWork.value || !searchTerm.value) return null;
	const category = articleTitle.value?.category;
	return '/works?q=' + encodeURIComponent(searchTerm.value) + (category ? '&category=' + category : '');
});
const appearNoteIsEdited = computed(() => appearNote.updatedAt != null);
const selectedEmoji = computed(() => !liked.value ? $appearNote.myReaction : null);
const reactionLabel = computed(() => selectedEmoji.value
	? i18n.ts._communityContent.changeReaction + ' ' + selectedEmoji.value
	: liked.value ? i18n.ts._community.unlike : i18n.ts._community.like);
const { saved, saving, saveNote } = useNoteFavorite(appearNote.id, false, clip);
const readable = computed(() => visible.value && !appearNote.isHidden && (!hasCw.value || showContent.value));
defineExpose({ archived, reply, visible, readable, prepareDiscussionRefresh });

// provide
provide(DI.mfmEmojiReactCallback, reactViaMfmEmoji);

// MkNoteDetailed固有
const commentCount = ref(appearNote.repliesCount);
const repostCount = ref(appearNote.renoteCount);
let countVersion = 0;

// Reconcile missed activity without remounting the reader, resetting the
// selected tab or losing loaded pages when returning to an unchanged post.
function prepareDiscussionRefresh() {
	const apply = prepareRefresh();
	const version = countVersion;
	return (updated: Misskey.entities.Note) => {
		if (!likePending.value) apply(updated);
		if (openRoster.value) rosterRevision.value++;
		void loadPin();
		if (version !== countVersion) return;
		countVersion++;
		// An edit or a replacement can leave the total unchanged. Recheck the
		// loaded window in place, within the replies endpoint's 100 item limit.
		const replies = repliesPaginator.value;
		if (openedComments.value && openedAll.value && loadComments.value &&
			(updated.repliesCount > 0 || replies.items.value.length || replies.error.value)) {
			if (replies.items.value.length <= 100) {
				void replies.init({ keepUntilSuccess: true, preservePages: true });
			} else if (commentCount.value !== updated.repliesCount) {
				void replies.fetchNewer();
			}
		}
		if (repostCount.value !== updated.renoteCount && tab.value === 'renotes' && renotesPaginator.items.value.length <= 100) {
			void renotesPaginator.init({ keepUntilSuccess: true, preservePages: true });
		}
		commentCount.value = updated.repliesCount;
		repostCount.value = updated.renoteCount;
	};
}

async function refreshCounts() {
	const version = ++countVersion;
	const updated = await misskeyApi('notes/show', { noteId: appearNote.id }).catch(() => null);
	if (!updated || updated.isHidden || version !== countVersion) return;
	commentCount.value = updated.repliesCount;
	repostCount.value = updated.renoteCount;
}

let inactive = false;
const tab = ref(props.resumeReplyId ? 'replies' : props.initialTab);
// Keep expanded threads mounted across the three tabs, but don't fetch them
// when opening a direct link to a list of reactions or reposts.
provide(DI.commentsActive, computed(() => tab.value === 'replies'));
const openedComments = ref(false);
watch(tab, current => {
	if (current === 'replies') openedComments.value = true;
}, { immediate: true });
const commentsOnly = computed(() => tab.value === 'replies' && !repostCount.value && !$appearNote.reactionCount);
const reactionTabType = ref<string | null>(null);
const emojiCount = computed(() => appearNote.reactionAcceptance === 'likeOnly' ? 0
	: Object.values(extraReactions.value).reduce((total, count) => total + count, 0));
const reactionTypes = computed(() => Object.keys($appearNote.reactions).filter(key => $appearNote.reactions[key] > 0));
watch(reactionTypes, types => {
	if (types.length < 2 || (reactionTabType.value && !types.includes(reactionTabType.value))) reactionTabType.value = null;
});

const renotesPaginator = markRaw(new Paginator('notes/renotes', {
	limit: 15,
	canFetchDetection: 'limit',
	params: {
		noteId: appearNote.id,
	},
}));

const reactionsPaginator = computed(() => markRaw(new Paginator('notes/reactions', {
	limit: 15,
	canFetchDetection: 'limit',
	params: { noteId: appearNote.id, type: reactionTabType.value },
})));

// A new tab or filter already fetches its own first page. Coalesce remote
// reactions while the same roster is visible, without dropping loaded pages.
const openRoster = computed(() => visible.value && !episodeCollapsed.value && tab.value === 'reactions' && reactionTypes.value.length ? reactionsPaginator.value : null);
const rosterRevision = ref(0);
watch(openRoster, (page, _, cleanup) => {
	if (!page) return;
	let pending: number | undefined;
	let ownChange = false;
	const due = ref(false);
	const refresh = () => {
		window.clearTimeout(pending);
		pending = undefined;
		due.value = false;
		if (inactive || window.document.hidden) return;
		// The API accepts at most 100. Keep a deep list on incoming events,
		// but rebase it on our own edit so a removed reaction cannot linger.
		const withinLimit = page.items.value.length <= 100;
		if (withinLimit || ownChange) void page.init({ keepUntilSuccess: true, preservePages: withinLimit });
		else void page.fetchNewer();
		ownChange = false;
	};
	// Newer pages alone cannot delete an old entry. A delayed undo must
	// only remove the matching emoji, never its replacement.
	type RosterChange = { userId: string; reaction: string; removing: boolean };
	const changes: RosterChange[] = [];
	const busy = computed(() => page.fetching.value || page.fetchingOlder.value || page.fetchingNewer.value);
	const dropPrevious = ({ userId, reaction, removing }: RosterChange) => {
		const row = page.items.value.find(item => item.user.id === userId);
		if (row && (normalizeReaction(row.type) === normalizeReaction(reaction)) === removing) page.removeItem(row.id);
	};
	// An in-flight page can cross the API limit and contain stale rows.
	// Reconcile after it lands, without disturbing its pagination cursor.
	const reconcile = (event: RosterChange) => {
		if (busy.value) changes.push(event);
		else dropPrevious(event);
	};
	const onAdd = (event: { userId: string; reaction: string }) => reconcile({ ...event, removing: false });
	const onRemove = (event: { userId: string; reaction: string }) => reconcile({ ...event, removing: true });
	noteEvents.on(`reacted:${appearNote.id}`, onAdd);
	noteEvents.on(`unreacted:${appearNote.id}`, onRemove);
	const stop = watch([
		() => $appearNote.myReaction,
		() => reactionTabType.value ? $appearNote.reactions[reactionTabType.value] : JSON.stringify($appearNote.reactions),
		rosterRevision,
	], ([mine], [previous]) => {
		ownChange ||= mine !== previous;
		if (ownChange && !page.fetchingOlder.value) refresh();
		else pending ??= window.setTimeout(() => { due.value = true; }, 300);
	});
	const stopWaiting = watch([due, busy], ([ready, loading]) => {
		if (loading) return;
		for (const change of changes) dropPrevious(change);
		changes.length = 0;
		if (ready) refresh();
	});
	cleanup(() => {
		noteEvents.off(`reacted:${appearNote.id}`, onAdd);
		noteEvents.off(`unreacted:${appearNote.id}`, onRemove);
		stop();
		stopWaiting();
		window.clearTimeout(pending);
	});
}, { immediate: true });

const interactionBar = useTemplateRef('interactionBar');
const loadComments = ref(!props.visitorPage || !!props.commentId || !!props.resumeReplyId || typeof IntersectionObserver === 'undefined');
watch(interactionBar, (element, _, cleanup) => {
	if (!element || loadComments.value) return;
	const observer = new IntersectionObserver(entries => {
		if (entries.some(entry => entry.isIntersecting)) {
			loadComments.value = true;
			observer.disconnect();
		}
	}, { rootMargin: '320px' });
	observer.observe(element);
	cleanup(() => observer.disconnect());
});

const commentOrders = ['newest', 'hot', 'oldest'] as const;
const commentOrder = ref<typeof commentOrders[number]>('newest');
// In the author's view the thread is rooted at the post itself.
const authorOnly = ref(!!props.resumeReplyId && !props.commentId);
// Keep expanded replies and pagination when toggling the author filter.
const openedAll = ref(!authorOnly.value);
watch(authorOnly, only => {
	if (!only) openedAll.value = true;
});
const showFilters = computed(() => commentCount.value > 1 || authorOnly.value || commentOrder.value !== 'newest' ||
	(commentCount.value === 1 && ((located.value?.repliesCount ?? 0) > 0 || repliesPaginator.value.items.value.some(item => item.repliesCount > 0))));
const targetEl = useTemplateRef('targetEl');
const located = ref<Misskey.entities.Note | null>();
const targetError = ref(false);
let targetVersion = 0;

const pinnedReply = shallowRef<Misskey.entities.Note | null>(null);
let pinVersion = 0;
let pinSaving = false;
const pinEnabled = computed(() => !appearNote.replyId && !archived.value && visible.value);
provide(DI.replyPin, !appearNote.replyId && !archived.value ? {
	postId: appearNote.id, authorId: appearNote.userId, current: pinnedReply, toggle: togglePin,
} : null);

async function fetchPin() {
	const [item] = await misskeyApi('notes/replies', { noteId: appearNote.id, pinnedOnly: true, limit: 1 });
	return item?.replyId === appearNote.id && !item.isHidden && !item.deletedAt ? item : null;
}

async function loadPin() {
	if (!openedComments.value || !loadComments.value || !pinEnabled.value || pinSaving) return;
	const version = ++pinVersion;
	try {
		const item = await fetchPin();
		if (version === pinVersion) pinnedReply.value = item;
	} catch {
		// A failed lookup must not hide the normal chronological discussion.
		if (version === pinVersion) pinnedReply.value = null;
	}
}

async function togglePin(reply: Misskey.entities.Note, pinned: boolean) {
	if (pinSaving || !pinEnabled.value || $i?.id !== appearNote.userId || reply.replyId !== appearNote.id) return;
	pinSaving = true;
	try {
		const version = ++pinVersion;
		// Another device may have changed the selection since opening the menu.
		const current = await fetchPin();
		if (version !== pinVersion) return;
		pinnedReply.value = current;
		if (pinned === (current?.id === reply.id)) return;
		if (pinned && current && (await os.confirm({ type: 'question', text: i18n.ts._communityContent.replaceReply })).canceled) return;
		if (version !== pinVersion) return;
		await misskeyApi('notes/pin-reply', { noteId: appearNote.id, replyId: reply.id, pinned });
		if (version !== pinVersion) return;
		pinnedReply.value = pinned ? reply : null;
		os.toast(pinned ? i18n.ts._communityContent.pinnedReply : i18n.ts._communityContent.unpinnedReply);
	} catch {
		os.toast(i18n.ts._communityContent.pinFailed);
	} finally {
		pinSaving = false;
		void loadPin();
	}
}

watch([openedComments, loadComments, pinEnabled], () => {
	if (pinEnabled.value) void loadPin();
	else {
		pinVersion++;
		pinnedReply.value = null;
	}
}, { immediate: true });

async function loadTarget(background = false) {
	const version = ++targetVersion;
	const targetId = props.commentId;
	if (!background) located.value = undefined;
	targetError.value = false;
	if (!targetId) return;
	try {
		const [item] = await misskeyApi('notes/replies', { noteId: appearNote.id, targetId, limit: 1 });
		if (version !== targetVersion) return;
		located.value = item?.id === targetId && item.replyId === appearNote.id && !item.isHidden ? item : null;
		if (!located.value) repliesPaginator.value.removeItem(targetId);
	} catch {
		if (version === targetVersion && !located.value) targetError.value = true;
	}
}

watch(() => props.commentId, id => {
	if (id) {
		tab.value = 'replies';
		authorOnly.value = false;
	}
	void loadTarget();
}, { immediate: true });

// Scroll to the reserved slot once. A late API result must not drag the reader back.
watch([targetEl, () => props.commentId], ([el]) => {
	if (el?.isConnected) el.scrollIntoView({ block: 'nearest' });
}, { flush: 'post' });

// A reconnect can skip a deletion or a change in visibility. Only recheck
// the pinned and selected replies. Do not reload the thread or move the reader's position.
function recheckTarget() {
	if (inactive || window.document.hidden) return;
	void loadPin();
	if (props.commentId) void loadTarget(true);
}

onDeactivated(() => { inactive = true; });
onActivated(() => {
	if (!inactive) return;
	inactive = false;
	recheckTarget();
});
watch(openedComments, (opened, _, cleanup) => {
	if (!opened) return;
	const stream = $i ? useStream() : null;
	stream?.on('_connected_', recheckTarget);
	window.document.addEventListener('visibilitychange', recheckTarget);
	cleanup(() => {
		stream?.off('_connected_', recheckTarget);
		window.document.removeEventListener('visibilitychange', recheckTarget);
	});
}, { immediate: true });
onBeforeUnmount(() => {
	targetVersion++;
	pinVersion++;
});
useGlobalEvent('noteDeleted', id => {
	if (pinnedReply.value?.id === id || located.value?.id === id || repliesPaginator.value.items.value.some(item => item.id === id) ||
		renotesPaginator.items.value.some(item => item.id === id)) {
		void refreshCounts();
	}
	if (pinnedReply.value?.id === id) {
		pinVersion++;
		pinnedReply.value = null;
	}
	renotesPaginator.removeItem(id);
	repliesPaginator.value.removeItem(id);
	if (id === props.commentId) {
		targetVersion++;
		located.value = null;
		targetError.value = false;
	}
});
const repliesPaginator = computed(() => markRaw(new Paginator('notes/replies', {
	limit: 20,
	params: { noteId: appearNote.id },
	order: commentOrder.value === 'hot' ? 'newest' : commentOrder.value,
	canFetchDetection: 'limit',
	initialDirection: commentOrder.value === 'oldest' ? 'newer' : 'older',
})));
useGlobalEvent('notePosted', note => {
	if (note.replyId !== appearNote.id && note.renoteId !== appearNote.id) return;
	void refreshCounts();
	if (note.replyId === appearNote.id && $i && note.userId === $i.id && !inactive) {
		tab.value = 'replies';
		if (appearNote.userId !== $i.id) authorOnly.value = false;
	}
	if (note.replyId === appearNote.id && openedAll.value && openedComments.value && loadComments.value) {
		const page = repliesPaginator.value;
		// A different posting account may see private data the reader cannot.
		// Only reuse our own receipt, preserving loaded pages and open threads.
		if (note.userId !== $i?.id || page.fetching.value || page.error.value) {
			void page.reload();
		} else if (!page.items.value.some(item => item.id === note.id)) {
			commentCount.value++;
			// Timeline trimming must not discard earlier pages of a discussion.
			if (commentOrder.value !== 'oldest') page.unshiftItems([note], false);
			// Don't advance the newest cursor past unseen pages in oldest-first mode.
			else if (!page.canFetchNewer.value && !page.fetchingNewer.value) page.pushItems([note]);
		}
	}
	if (note.renoteId === appearNote.id && tab.value === 'renotes') void renotesPaginator.reload();
});

const conversation = ref<Misskey.entities.Note[]>();
const conversationLoading = ref(false);
const conversationError = ref(false);

async function loadConversation() {
	if (appearNote.replyId == null || conversationLoading.value || conversation.value != null) return;
	conversationLoading.value = true;
	conversationError.value = false;
	try {
		const res = await misskeyApi('notes/conversation', { noteId: appearNote.replyId });
		conversation.value = res.reverse();
	} catch {
		conversationError.value = true;
	} finally {
		conversationLoading.value = false;
	}
}

// Enter on descendants belongs to the focused control.
function toggleContent() {
	if (hasCw.value) showContent.value = !showContent.value;
}

// キーボードショートカットマップ
const keymap = {
	'r': () => reply(),
	'e|a|plus': () => react(),
	'q': () => renote(),
	'm': () => showMenu(),
	'c': () => {
		if (!prefer.s.showClipButtonInNoteFooter) return;
		clip();
	},
	'o': () => {
		galleryEl.value?.openGallery();
	},
	'v': toggleContent,
	'esc': {
		allowRepeat: true,
		callback: () => blur(),
	},
} as const satisfies Keymap;
</script>

<style lang="scss" module>
@use './note-actions.scss' as actions;

.editorialTopics {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px 12px;
}

@include actions.editorial-footer;

.workSearch {
	display: inline-flex;
	min-width: 0;
	align-items: center;
	gap: 5px;
	box-sizing: border-box;
	padding-inline: 10px;
	border-radius: 99px;
	background: var(--MI_THEME-accentedBg);
	> span { min-width: 0; }
	max-width: 100%;
	white-space: nowrap;
	min-height: 34px;
	font-size: max(var(--MI-captionSize), .92em);
	@media (pointer: coarse) { min-height: var(--MI-touchTarget); }
}

.root {
	position: relative;
	transition: box-shadow 0.1s ease;
	overflow: clip;
	contain: content;

	&:focus-visible {
		outline: none;

		&::after {
			content: "";
			pointer-events: none;
			display: block;
			position: absolute;
			z-index: 10;
			top: 0;
			left: 0;
			right: 0;
			bottom: 0;
			margin: auto;
			width: calc(100% - 8px);
			height: calc(100% - 8px);
			border: dashed 2px var(--MI_THEME-focus);
			border-radius: var(--MI-radius);
			box-sizing: border-box;
		}
	}
}

.replyTo {
	opacity: 0.7;
	padding-bottom: 0;
}

.replyToMore {
	opacity: 0.7;
}

.conversationAction {
	display: inline-flex;
	align-items: center;
	gap: 5px;
	min-height: 44px;
}

.conversationError {
	padding: 0 var(--inset, 16px) 8px;
	font-size: .9em;
	color: var(--MI_THEME-muted);
}

.renote {
	display: flex;
	align-items: center;
	padding: 10px 22px 0;
	font-size: .88em;
	line-height: 1.4;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
}

.renoteIcon {
	flex: none;
	width: 36px;
	margin-inline-end: 10px;
	text-align: end;
	font-size: 1.3em;
	color: var(--MI_THEME-renote);
}

.renoteText {
	min-width: 0;
	overflow: hidden;
	white-space: nowrap;
}

.renoteText > span {
	display: flex;
	align-items: baseline;
	gap: .3em;
}

.renoteName {
	overflow: hidden;
	text-overflow: ellipsis;
	font-weight: bold;
}

.renoteInfo {
	display: flex;
	align-items: center;
	flex: none;
	margin-inline-start: auto;
	font-size: 0.9em;
}

.renoteTime {
	display: inline-flex;
	align-items: center;
	min-height: 36px;
	padding-inline: 8px;
	border-radius: 18px;
	color: inherit;
	&:hover, &:focus-visible {
		color: var(--MI_THEME-accent);
		background: var(--MI_THEME-accentedBg);
	}
}

.renote + .note {
	padding-top: 8px;
}

.note {
	padding: 32px;
	font-size: 1.2em;

	&:hover > .main > .footer > .button {
		opacity: 1;
	}
}

.noteHeader {
	display: flex;
	position: relative;
	margin-bottom: 16px;
	align-items: center;
}

.noteHeaderAvatar {
	display: block;
	flex-shrink: 0;
	width: 58px;
	height: 58px;
}

.noteHeaderBody {
	min-width: 0;
	flex: 1;
	display: flex;
	flex-direction: column;
	justify-content: center;
	padding-left: 16px;
	font-size: 0.95em;
}

.noteHeaderName {
	display: inline-flex;
	max-width: 100%;
	min-width: 24px;
	font-weight: bold;
	line-height: max(24px, 1.3em);
}

.isBot {
	display: inline-block;
	margin: 0 0.5em;
	padding: 4px 6px;
	font-size: 80%;
	line-height: 1;
	border: solid 0.5px var(--MI_THEME-divider);
	border-radius: 4px;
}

.noteHeaderInfo {
	float: right;
}

.noteHeaderAccount {
	display: flex;
}

.noteHeaderUsername {
	font-size: .88em;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	margin-bottom: 2px;
	margin-right: 0.5em;
	line-height: 1.3;
	word-wrap: anywhere;
}

.noteContent {
	container-type: inline-size;
	overflow-wrap: break-word;

	&[data-visitor-note-body] {
		scroll-margin-block-start: calc(var(--MI-stickyTop, 0px) + 12px);
	}

	&:focus-visible {
		outline: 2px solid var(--MI_THEME-fg);
		outline-offset: 4px;
	}
}

.cw {
	cursor: default;
	display: block;
	margin: 0;
	padding: 0;
	overflow-wrap: break-word;
}

.translation {
	border: solid 0.5px var(--MI_THEME-divider);
	border-radius: var(--MI-radius);
	padding: 12px;
	margin-top: 8px;
}

.poll {
	font-size: 80%;
}

.quote {
	margin: 10px 0 4px;
	min-width: 0;
}

.channel {
	opacity: 0.7;
	font-size: 80%;
}

.chips { margin-top: 6px; }

.noteFooterInfo {
	margin: 16px 0;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	font-size: 0.9em;

	> a {
		display: inline-block;
		line-height: max(24px, 1.4em);
	}
}

.noteFooterEdited {
	margin-left: 0.5em;
}

@include actions.note-actions;

.reply:not(:first-child) {
	border-top: solid 0.5px var(--MI_THEME-divider);
}

.hotHint {
	display: block;
	padding: 10px 16px 0;
	opacity: .8;
}

.context {
	display: flex;
	align-items: center;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 4px;
	padding: 0 16px;
	min-height: 44px;
	font-size: .9em;

	a {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
	}
}

.located {
	scroll-margin-block: 80px 180px;
	margin-top: 8px;
	border-bottom: 1px solid var(--MI_THEME-divider);

	> .context {
		padding-inline: var(--inset);
		color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	}
}

.emptyDiscussion {
	padding-block: 14px;
	text-align: center;
	text-wrap: balance;
	line-height: var(--MI-replyLine);
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
}

.startDiscussion {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	justify-items: center;
	padding: 8px 16px;
	overflow-wrap: anywhere;

	> a { padding-block: 12px; }
}

.commentFilters {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
	margin-inline-start: auto;
	padding-inline: 8px;
	font-size: .9em;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));

	button:only-child { margin-inline-start: auto; }

	button, select {
		min-height: 44px;
		padding-inline: 10px;
		border-radius: 22px;
		white-space: nowrap;
	}

	button[aria-pressed="true"] {
		background: var(--MI_THEME-accentedBg);
		color: var(--MI_THEME-accent);
		font-weight: 600;
	}
}

.sort {
	position: relative;
	select {
		appearance: none;
		border: 0;
		color: inherit;
		background: transparent;
		cursor: pointer;
		padding-inline-end: 26px;
		font: inherit;
	}
	option { background: var(--MI_THEME-panel); }
	i {
		position: absolute;
		inset-inline-end: 8px;
		top: 50%;
		transform: translateY(-50%);
		pointer-events: none;
	}
}

.quickComment {
	display: none;

	@media (max-width: 500px) {
		display: block;
		position: sticky;
		bottom: 0;
		z-index: 2;
		padding: 8px 12px;
		background: var(--MI_THEME-panel);
		border-top: 1px solid var(--MI_THEME-divider);

		button {
			width: 100%;
			min-height: 44px;
			text-align: start;
			padding: 10px 16px;
			background: var(--MI_THEME-bg);
			border-radius: 20px;
		}
	}
}

.tabs {
	flex-wrap: wrap;
	align-items: center;
	border-top: solid 0.5px var(--MI_THEME-divider);
	border-bottom: solid 0.5px var(--MI_THEME-divider);
	display: flex;
}

.tab {
	flex: 1;
	padding: 12px 8px;
	border-top: solid 2px transparent;
	border-bottom: solid 2px transparent;
}

.tabActive {
	border-bottom: solid 2px var(--MI_THEME-accent);
}

.single .tab {
	display: inline-flex;
	align-items: center;
	box-sizing: border-box;
	font-weight: 600;
}

.tab_renotes, .tab_reactions {
	padding: 16px;
}

.participants {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(min(270px, 100%), 1fr));
	gap: 12px;
}

.repost, .repostAuthor {
	display: flex;
	align-items: center;
	gap: 12px;
	min-width: 0;
}

.repost {
	padding: 12px 16px;
	border-radius: var(--MI-controlRadius);
	background: var(--MI_THEME-panel);
}

.repostAuthor {
	flex: 1;
	min-height: 44px;
}

.repostAvatar {
	flex: none;
	width: 34px;
	height: 34px;
}

.repostName {
	display: grid;
	min-width: 0;
	line-height: 1.4;

	> * {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	> :first-child { font-weight: 600; }
	> :last-child {
		color: var(--MI_THEME-muted, var(--MI_THEME-fg));
		font-size: var(--MI-captionSize);
	}
}

.repostMeta {
	display: grid;
	justify-items: end;
	max-width: 45%;
	text-align: end;
	font-size: .88rem;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
}

.quoteLink {
	position: relative;
	color: var(--MI_THEME-accent);
	font-weight: 600;

	&::after {
		content: "";
		position: absolute;
		inset: -10px -8px -14px;
	}
}

.reactionTabs {
	display: flex;
	gap: 8px;
	flex-wrap: wrap;
	margin-bottom: 8px;
}

.tabCount {
	margin-inline-start: .35em;
	font-size: .9em;
	font-variant-numeric: tabular-nums;
}

.reactionTab {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-height: 44px;
	padding-inline: 14px;
	background: var(--MI_THEME-bg);
	border-block: 5px solid var(--MI_THEME-panel);
	border-radius: 22px;

	&[aria-pressed=true] {
		background: var(--MI_THEME-accentedBg);
		color: var(--MI_THEME-accent);
	}
}

@container (max-width: 500px) {
	.root {
		font-size: 0.9em;
	}
}

@container (max-width: 450px) {
	.renote {
		padding: 8px 16px 0 16px;
	}

	.note {
		padding: 16px;
	}

	.noteHeaderAvatar {
		width: 50px;
		height: 50px;
	}
}

@container (max-width: 300px) {
	.root {
		font-size: 0.825em;
	}

	.noteHeaderAvatar {
		width: 50px;
		height: 50px;
	}

}

.muted {
	padding: 8px;
	text-align: center;
	opacity: 0.7;
}

.archive {
	font-size: 0.82em;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	align-self: center;
}

.deleted {
	padding: 14px;
	font-size: 0.9em;
	line-height: 1.6;
	color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	background: var(--MI_THEME-bg);
	border-radius: 10px;
}

.reading {
	--inset: 22px;
	--avatar: 48px;
	border-radius: var(--MI-radius);
	background: var(--MI_THEME-bg);
	box-shadow: var(--home-shadow);
	font-size: 1rem;

	.note {
		padding: var(--inset) var(--inset) 10px;
		font-size: 1.14rem;
	}
	.context { padding-inline: var(--inset); }
	.replyTo, .replyToMore {
		--note-account-size: .88rem;
		opacity: 1;
		padding: 4px var(--inset) 12px;
		font-size: .95rem;
		line-height: 1.5;
		color: var(--home-muted, var(--MI_THEME-fg));
	}
	.noteHeader { margin-bottom: 10px; }
	.noteHeaderAvatar { width: var(--avatar); height: var(--avatar); }
	.noteHeaderBody {
		gap: 2px;
		line-height: 1.35;
		padding-left: 12px;
		font-size: 1rem;
		overflow-wrap: anywhere;
		> * { min-width: 0; }
	}
	.noteHeaderUsername, .noteFooterInfo {
		margin: 0;
		font-size: var(--MI-captionSize);
		color: var(--MI_THEME-muted, var(--MI_THEME-fg));
		opacity: 1;
	}
	.noteFooterInfo { margin-block: 12px 4px; font-variant-numeric: tabular-nums; }
	.menu {
		flex: none;
		width: 44px;
		height: 44px;
		margin: -4px -12px -4px 0;
		color: var(--MI_THEME-muted, var(--MI_THEME-fg));
	}
	.noteContent {
		line-height: var(--MI-readingLine);
		overflow-wrap: anywhere;
		color: var(--home-ink, var(--MI_THEME-fg));
		a[href^="/tags/"] {
			font-weight: 500;
			overflow-wrap: anywhere;
			margin-inline-end: .18em;
		}
	}
	.gallery {
		margin-top: 12px;
	}
	@container (min-width: 541px) {
		.chips { margin-top: 13px; }
	}
	.chips.standard > button {
		height: 30px;
		border-radius: 7px;
		padding-inline: 7px;
		font-size: 17px;
		> span { font-size: 13px; line-height: 30px; }
	}
	.footer { margin: 6px -6px 0; justify-content: space-between; }
	.footerButton {
		flex: 0 1 auto;
		font-size: 1.1rem;
		padding-inline: 6px;
		.actionLabel { display: none; }
		@container (min-width: 580px) {
			.actionLabel { display: inline; font-size: .9rem; }
		}
	}

	.tabs {
		margin-top: var(--home-gap, 16px);
		border-top: 0;
		padding-inline: 8px;
		overflow-x: auto;
		border-radius: var(--MI-radius) var(--MI-radius) 0 0;
	}
	.note, .tabs, .tabs + div {
		background: var(--MI_THEME-panel);
	}
	.note { border-radius: var(--MI-radius); }
	.tab {
		position: relative;
		flex: none;
		white-space: nowrap;
		padding-inline: 16px;
		min-height: 52px;
		border: 0;
		> i { display: none; }
	}
	.tabActive {
		color: var(--MI_THEME-accent);
		font-weight: 600;
		&::after {
			content: '';
			position: absolute;
			inset: auto 12px 0;
			height: 3px;
			border-radius: 3px;
			background: var(--MI_THEME-accent);
		}
	}
	@container (max-width: 490px) {
		.tabs:not(.single) .commentFilters {
			flex-basis: 100%;
			justify-content: space-between;
			padding: 0;
		}
	}

	@container (max-width: 540px) {
		--inset: 16px;
		--avatar: 39px;
		.note { font-size: 1.06rem; padding-bottom: 6px; }
		.noteHeaderBody { padding-left: 10px; }
		.footer { margin-top: 2px; }
		.gallery { margin-top: 9px; }
		.tab { min-height: 46px; padding-inline: 12px; }
		.single .commentFilters { padding-inline: 0; }
		.footerButton { font-size: 1rem; }
	}
	@container (max-width: 350px) {
		.tab { padding-inline: 5px; }
	}
}
</style>
