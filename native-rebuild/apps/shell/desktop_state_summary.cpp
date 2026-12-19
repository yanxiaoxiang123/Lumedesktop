#include "apps/shell/desktop_state_summary.h"
#include "platform/windows/text_util.h"
#include <array>
#include <cstddef>

namespace lume::shell {
namespace {
using Text=std::wstring_view;
void SkipSpace(Text input,std::size_t& at){
    while(at<input.size()&&(input[at]==L' '||input[at]==L'\t'||input[at]==L'\n'||input[at]==L'\r'))++at;
}
bool SkipString(Text input,std::size_t& at){
    if(at>=input.size()||input[at++]!=L'"')return false;
    while(at<input.size()){
        const auto value=input[at++];
        if(value==L'"')return true;
        if(value==L'\\'){
            if(at>=input.size())return false;
            if(input[at++]==L'u'){
                for(int index=0;index<4;++index)
                    if(at>=input.size()||!((input[at]>=L'0'&&input[at]<=L'9')||(input[at]>=L'a'&&input[at]<=L'f')||
                        (input[at]>=L'A'&&input[at]<=L'F')))return false;
                    else ++at;
            }
        } else if(static_cast<unsigned>(value)<0x20)return false;
    }
    return false;
}
bool ReadString(Text input,std::size_t& at,std::wstring& out){
    out.clear();
    if(at>=input.size()||input[at++]!=L'"')return false;
    while(at<input.size()){
        const auto value=input[at++];
        if(value==L'"')return true;
        if(value!=L'\\'){out.push_back(value);continue;}
        if(at>=input.size())return false;
        const auto escape=input[at++];
        if(escape==L'"'||escape==L'\\'||escape==L'/')out.push_back(escape);
        else if(escape==L'b')out.push_back(L'\b');
        else if(escape==L'f')out.push_back(L'\f');
        else if(escape==L'n')out.push_back(L'\n');
        else if(escape==L'r')out.push_back(L'\r');
        else if(escape==L't')out.push_back(L'\t');
        else if(escape==L'u'){
            unsigned code=0;
            for(int index=0;index<4;++index){
                if(at>=input.size())return false;
                const auto digit=input[at++];code<<=4;
                if(digit>=L'0'&&digit<=L'9')code+=digit-L'0';
                else if(digit>=L'a'&&digit<=L'f')code+=10+digit-L'a';
                else if(digit>=L'A'&&digit<=L'F')code+=10+digit-L'A';
                else return false;
            }
            out.push_back(static_cast<wchar_t>(code)); // Health values are ASCII; preserve \u for logs.
        } else return false;
    }
    return false;
}
bool SkipValue(Text input,std::size_t& at,int depth=0){
    SkipSpace(input,at);
    if(at>=input.size()||depth>64)return false;
    if(input[at]==L'"')return SkipString(input,at);
    if(input[at]==L'{'||input[at]==L'['){
        const wchar_t close=input[at]==L'{'?L'}':L']';
        ++at;
        for(;;){
            SkipSpace(input,at);
            if(at>=input.size())return false;
            if(input[at]==close){++at;return true;}
            if(input[at]==L','||input[at]==L':'){++at;continue;}
            if(!SkipValue(input,at,depth+1))return false;
        }
    }
    const auto start=at;
    while(at<input.size()&&input[at]!=L','&&input[at]!=L'}'&&input[at]!=L']'&&
        input[at]!=L' '&&input[at]!=L'\t'&&input[at]!=L'\n'&&input[at]!=L'\r')++at;
    return at>start;
}
}
std::optional<StateLogSummary> SummarizeStateLog(std::wstring_view message){
    constexpr std::array<const wchar_t*,9> fields{L"error",L"weatherError",L"materialStatus",L"loadStatus",
        L"status",L"enabled",L"running",L"mode",L"pendingRecovery"};
    std::array<std::optional<std::wstring>,fields.size()> values;
    std::wstring type;
    std::size_t at=0;
    SkipSpace(message,at);
    if(at>=message.size()||message[at++]!=L'{')return std::nullopt;
    bool closed=false;
    while(at<message.size()){
        SkipSpace(message,at);
        if(at<message.size()&&message[at]==L'}'){++at;closed=true;break;}
        std::wstring key;
        if(!ReadString(message,at,key))return std::nullopt;
        SkipSpace(message,at);
        if(at>=message.size()||message[at++]!=L':')return std::nullopt;
        SkipSpace(message,at);
        bool wanted=key==L"type";
        std::size_t field=fields.size();
        for(std::size_t index=0;index<fields.size();++index)
            if(key==fields[index])field=index;
        if(!wanted&&field==fields.size()){if(!SkipValue(message,at))return std::nullopt;}
        else {
            std::wstring value;
            bool captured=false;
            if(at<message.size()&&message[at]==L'"')captured=ReadString(message,at,value);
            else {
                const auto start=at;
                while(at<message.size()&&message[at]!=L','&&message[at]!=L'}'&&
                    message[at]!=L' '&&message[at]!=L'\t'&&message[at]!=L'\n'&&message[at]!=L'\r')++at;
                const auto token=message.substr(start,at-start);
                if(token==L"true"||token==L"false"){value.assign(token);captured=true;}
                else if(at==start)return std::nullopt;
            }
            if(!captured)return std::nullopt;
            if(wanted)type=std::move(value);
            else values[field]=std::move(value);
        }
        SkipSpace(message,at);
        if(at<message.size()&&message[at]==L','){++at;continue;}
        if(at<message.size()&&message[at]==L'}'){++at;closed=true;break;}
        return std::nullopt;
    }
    if(!closed)return std::nullopt;
    const auto typeText=lume::text::Utf8(type);
    if(typeText.size()<7||typeText.compare(typeText.size()-6,6,"-state")!=0)return std::nullopt;
    std::string signature;
    for(std::size_t index=0;index<fields.size();++index){
        if(!values[index])continue;
        signature+=" ";
        signature+=lume::text::Utf8(fields[index]);
        signature+="=";
        signature+=lume::text::Utf8(*values[index]);
    }
    if(signature.empty())return std::nullopt;
    return StateLogSummary{typeText,std::move(signature)};
}
}
