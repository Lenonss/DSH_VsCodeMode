/**
 * Markdown 预览本地路径解析纯函数测试：相对/绝对路径归一化、协议与非法字符拦截、
 * 文件路由 URL 拼装，以及从 `<img src>` 反查本地路径。
 * 全部为 node 可跑的纯逻辑断言，不触 React/DOM。
 * 作者 ddj 2026年12月30号
 */
import { describe, expect, it } from 'vitest'
import { docImageUrl, localImagePathOf, resolveDocTarget } from '../src/client/md/mdDocPaths.js'

describe('resolveDocTarget 相对路径', () => {
  it('同级相对目标基于文件所在目录拼接', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'art/x.png')).toBe('D:/proj/docs/art/x.png')
  })

  it('./ 前缀指向当前目录', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', './x.png')).toBe('D:/proj/docs/x.png')
  })

  it('../ 前缀回到上级目录', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', '../shared/x.png')).toBe('D:/proj/shared/x.png')
  })

  it('POSIX 基准下 ../ 回到上级目录', () => {
    expect(resolveDocTarget('/home/u/docs/guide.md', '../shared/x.png')).toBe('/home/u/shared/x.png')
  })

  it('子目录内文档以自身目录为基准', () => {
    expect(resolveDocTarget('D:/proj/docs/sub/page.md', '../img/a.png')).toBe('D:/proj/docs/img/a.png')
  })

  it('多段 ../ 逐级回退', () => {
    expect(resolveDocTarget('D:/proj/docs/sub/page.md', '../../shared/a.png')).toBe('D:/proj/shared/a.png')
  })
})

describe('resolveDocTarget Windows 盘符与分隔符', () => {
  it('盘符与反斜杠统一成正斜杠', () => {
    expect(resolveDocTarget(undefined, 'C:\\proj\\art\\x.png')).toBe('C:/proj/art/x.png')
  })

  it('反斜杠相对目标基于 Windows 文档目录', () => {
    expect(resolveDocTarget('D:\\proj\\doc.md', 'art\\x.png')).toBe('D:/proj/art/x.png')
  })

  it('折叠重复斜杠并消掉 ./ 段', () => {
    expect(resolveDocTarget(undefined, 'D:/proj/./art//x.png')).toBe('D:/proj/art/x.png')
  })

  it('绝对目标中的 .. 从盘符根起算', () => {
    expect(resolveDocTarget(undefined, 'C:/a/../b/x.png')).toBe('C:/b/x.png')
  })

  it('保留盘符原始大小写', () => {
    expect(resolveDocTarget(undefined, 'c:/proj/x.png')).toBe('c:/proj/x.png')
  })

  it('Windows 绝对目标不要求提供 docPath', () => {
    expect(resolveDocTarget(undefined, 'D:/proj/art/x.png')).toBe('D:/proj/art/x.png')
  })
})

describe('resolveDocTarget POSIX 绝对路径', () => {
  it('POSIX 绝对目标不要求提供 docPath', () => {
    expect(resolveDocTarget(undefined, '/var/tmp/x.png')).toBe('/var/tmp/x.png')
  })

  it('绝对目标里的 .. 与重复斜杠被归并', () => {
    expect(resolveDocTarget(undefined, '/home/u/docs/../img//a.png')).toBe('/home/u/img/a.png')
  })
})

describe('resolveDocTarget 编码与空白处理', () => {
  it('保留路径中的空格', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'art/my image.png')).toBe('D:/proj/docs/art/my image.png')
  })

  it('%20 解码成空格且路径中间空格不裁剪', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'art/%20x.png')).toBe('D:/proj/docs/art/ x.png')
  })

  it('UTF-8 百分号编码解码成中文', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'art/%E5%9B%BE.png')).toBe('D:/proj/docs/art/图.png')
  })

  it('已编码的空格与括号一并解码', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'art/%E5%9B%BE%20%281%29.png')).toBe('D:/proj/docs/art/图 (1).png')
  })

  it('目标首尾空白被裁掉', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', '  art/x.png  ')).toBe('D:/proj/docs/art/x.png')
  })

  it('剥离 ?query', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'art/x.png?v=1')).toBe('D:/proj/docs/art/x.png')
  })

  it('剥离 #fragment', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'art/x.png#top')).toBe('D:/proj/docs/art/x.png')
  })

  it('同时剥离 ?query 与 #fragment', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'art/x.png?v=1#frag')).toBe('D:/proj/docs/art/x.png')
  })

  it('只有 fragment 或 query 时返回 undefined', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', '#only')).toBeUndefined()
    expect(resolveDocTarget('D:/proj/docs/guide.md', '?v=1')).toBeUndefined()
  })

  it('坏百分号编码返回 undefined', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'art/%ZZ.png')).toBeUndefined()
  })

  it('空串与纯空白返回 undefined', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', '')).toBeUndefined()
    expect(resolveDocTarget('D:/proj/docs/guide.md', '   ')).toBeUndefined()
  })
})

describe('resolveDocTarget 非法协议、UNC 与控制字符', () => {
  it('拒绝 http/https 协议', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'http://example.com/a.png')).toBeUndefined()
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'https://example.com/a.png')).toBeUndefined()
  })

  it('拒绝 data/javascript 协议', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'data:image/png;base64,AAAA')).toBeUndefined()
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'javascript:alert(1)')).toBeUndefined()
  })

  it('拒绝 file/mailto 协议', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'file:///tmp/a.png')).toBeUndefined()
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'mailto:a@b.c')).toBeUndefined()
  })

  it('拒绝非绝对形式的盘符目标', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'C:auto.png')).toBeUndefined()
  })

  it('拒绝 //server UNC 路径', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', '//server/share/x.png')).toBeUndefined()
  })

  it('拒绝 \\\\server UNC 路径', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', '\\\\server\\share\\x.png')).toBeUndefined()
  })

  it('拒绝解码后以 // 开头的目标', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', '%2F%2Fserver/share/x.png')).toBeUndefined()
  })

  it('拒绝控制字符（含 %00 解码后）', () => {
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'art/a\u0000b.png')).toBeUndefined()
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'art/a\u007fb.png')).toBeUndefined()
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'art/a\nb.png')).toBeUndefined()
    expect(resolveDocTarget('D:/proj/docs/guide.md', 'art/a%00b.png')).toBeUndefined()
  })
})

describe('resolveDocTarget 基准缺失与越根', () => {
  it('docPath 缺失时相对目标返回 undefined', () => {
    expect(resolveDocTarget(undefined, 'art/x.png')).toBeUndefined()
    expect(resolveDocTarget(undefined, './x.png')).toBeUndefined()
  })

  it('docPath 为空串时相对目标返回 undefined', () => {
    expect(resolveDocTarget('', 'art/x.png')).toBeUndefined()
    expect(resolveDocTarget('   ', 'art/x.png')).toBeUndefined()
  })

  it('docPath 不是绝对路径时相对目标返回 undefined', () => {
    expect(resolveDocTarget('docs/guide.md', 'art/x.png')).toBeUndefined()
  })

  it('POSIX 目标 .. 越过根返回 undefined', () => {
    expect(resolveDocTarget('/home/u/doc.md', '../../../x.png')).toBeUndefined()
    expect(resolveDocTarget('/doc.md', '../x.png')).toBeUndefined()
    expect(resolveDocTarget(undefined, '/../x.png')).toBeUndefined()
  })

  it('Windows 盘符目标 .. 越过盘符根返回 undefined', () => {
    expect(resolveDocTarget('C:/doc.md', '../x.png')).toBeUndefined()
    expect(resolveDocTarget('C:/proj/doc.md', '../../x.png')).toBeUndefined()
    expect(resolveDocTarget(undefined, 'C:/../x.png')).toBeUndefined()
  })

  it('刚好回到根但不越界时保留根路径', () => {
    expect(resolveDocTarget('/home/u/doc.md', '../../x.png')).toBe('/x.png')
    expect(resolveDocTarget('C:/proj/doc.md', '../x.png')).toBe('C:/x.png')
  })
})

describe('docImageUrl 文件路由地址', () => {
  it('http 基址拼出 api/file 地址', () => {
    expect(docImageUrl('D:/proj/docs/a.md', 'art/x.png', 'http://127.0.0.1:3080/'))
      .toBe('http://127.0.0.1:3080/api/file?path=D%3A%2Fproj%2Fdocs%2Fart%2Fx.png')
  })

  it('https 基址带部署前缀时保留前缀', () => {
    expect(docImageUrl(undefined, '/home/u/a.png', 'https://example.com/app/'))
      .toBe('https://example.com/app/api/file?path=%2Fhome%2Fu%2Fa.png')
  })

  it('目标中的中文被百分号编码', () => {
    expect(docImageUrl(undefined, '/tmp/图.png', 'https://x.test/'))
      .toBe('https://x.test/api/file?path=%2Ftmp%2F%E5%9B%BE.png')
  })

  it('dsh-app 基址拼出桌面应用文件地址', () => {
    expect(docImageUrl(undefined, 'D:/proj/x.png', 'dsh-app://app/'))
      .toBe('dsh-app://app/api/file?path=D%3A%2Fproj%2Fx.png')
  })

  it('非法基址返回 undefined', () => {
    expect(docImageUrl('D:/proj/a.md', 'x.png', '')).toBeUndefined()
    expect(docImageUrl('D:/proj/a.md', 'x.png', 'ftp://host/')).toBeUndefined()
    expect(docImageUrl('D:/proj/a.md', 'x.png', 'file:///tmp/')).toBeUndefined()
    expect(docImageUrl('D:/proj/a.md', 'x.png', 'dsh-app://other/')).toBeUndefined()
    expect(docImageUrl('D:/proj/a.md', 'x.png', '/app/')).toBeUndefined()
  })

  it('基址前缀合法但 URL 构造失败返回 undefined', () => {
    expect(docImageUrl('D:/proj/a.md', 'x.png', 'http://')).toBeUndefined()
  })

  it('目标非法或无基准时返回 undefined', () => {
    expect(docImageUrl('D:/proj/a.md', 'https://example.com/a.png', 'http://127.0.0.1:3080/')).toBeUndefined()
    expect(docImageUrl('D:/proj/a.md', 'art/%ZZ.png', 'http://127.0.0.1:3080/')).toBeUndefined()
    expect(docImageUrl(undefined, 'art/x.png', 'http://127.0.0.1:3080/')).toBeUndefined()
  })
})

describe('localImagePathOf 从图片地址反查本地路径', () => {
  it('识别 http 文件路由并取回 path 参数', () => {
    expect(localImagePathOf('http://127.0.0.1:3080/api/file?path=D%3A%2Fproj%2Fart%2Fx.png'))
      .toBe('D:/proj/art/x.png')
  })

  it('识别带部署前缀的 https 文件路由并解码中文', () => {
    expect(localImagePathOf('https://host/prefix/api/file?path=%2Fhome%2Fu%2F%E5%9B%BE.png'))
      .toBe('/home/u/图.png')
  })

  it('识别 dsh-app 文件路由', () => {
    expect(localImagePathOf('dsh-app://app/api/file?path=%2Ftmp%2Fa.png')).toBe('/tmp/a.png')
  })

  it('非 api/file 地址返回 undefined', () => {
    expect(localImagePathOf('http://host/static/a.png')).toBeUndefined()
    expect(localImagePathOf('http://host/api/other?path=%2Fa.png')).toBeUndefined()
  })

  it('缺少 path 参数或参数为空时返回 undefined', () => {
    expect(localImagePathOf('http://host/api/file')).toBeUndefined()
    expect(localImagePathOf('http://host/api/file?path=')).toBeUndefined()
  })

  it('非法 URL 或相对地址返回 undefined', () => {
    expect(localImagePathOf('not a url')).toBeUndefined()
    expect(localImagePathOf('api/file?path=%2Ftmp%2Fa.png')).toBeUndefined()
  })
})
